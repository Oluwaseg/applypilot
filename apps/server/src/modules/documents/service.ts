import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  Document,
  DocumentVersion,
  ResumeProfile as ResumeProfileRow,
} from "@prisma/client";
import type { DocumentDto, ScanResultDto } from "@applypilot/shared-types";
import { ResumeProfileSchema, type ResumeProfile } from "@applypilot/validators";
import JSZip from "jszip";
import { prisma } from "../../db/prisma.js";
import { assertDirectory } from "../../lib/directory.js";
import { ApiError, badRequest, notFound } from "../../lib/errors.js";
import { convertDocxToPdf } from "../../lib/pdf.js";
import { extractText, extractPdfLinks, normalizeForComparison, textSimilarity, type FileFormat } from "./extract.js";
import { PARSER_VERSION, parseResume } from "./parse.js";
import { scanFolder, type ScanGroup, type ScannedFile } from "./scanner.js";
import { tailorProfileWithAi } from "./tailor.js";

type VersionWithProfile = DocumentVersion & { profile: ResumeProfileRow | null };
type DocWithVersions = Document & { versions: VersionWithProfile[] };

// Same-person resume variants share most vocabulary, so a loose threshold
// misses real drift. True DOCX/PDF pairs score ≈0.998; different tailored
// versions score ≈0.96.
const DRIFT_THRESHOLD = 0.995;

function safeReason(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "AI request timed out";
    return error.message.slice(0, 200);
  }
  return "AI request failed";
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function applyOverride(profile: ResumeProfile, override: Record<string, unknown>): ResumeProfile {
  const result = structuredClone(profile) as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(override)) {
    if (!(key in result)) continue;
    const current = result[key];
    result[key] = isPlainObject(value) && isPlainObject(current) ? { ...current, ...value } : value;
  }
  return result as unknown as ResumeProfile;
}

export function toDocumentDto(document: DocWithVersions): DocumentDto {
  let profile: ResumeProfile | null = null;
  const parsedVersion = document.versions.find((version) => version.profile);
  if (parsedVersion?.profile) {
    try {
      profile = JSON.parse(parsedVersion.profile.json) as ResumeProfile;
    } catch {
      profile = null;
    }
  }

  if (profile && document.overrideJson) {
    try {
      const override = JSON.parse(document.overrideJson) as Record<string, unknown>;
      profile = applyOverride(profile, override);
    } catch {
      // Ignore corrupt overrides rather than failing the whole listing.
    }
  }

  return {
    id: document.id,
    baseName: document.baseName,
    parseStatus: document.parseStatus as DocumentDto["parseStatus"],
    parseError: document.parseError,
    needsReview: document.needsReview,
    pairConfidence: document.pairConfidence,
    pdfPath: document.pdfPath,
    docxPath: document.docxPath,
    mtime: Number(document.mtime),
    size: document.size,
    updatedAt: document.updatedAt.toISOString(),
    profile,
    versions: document.versions
      .slice()
      .sort((a, b) => a.format.localeCompare(b.format))
      .map((version) => ({
        id: version.id,
        label: version.label,
        format: version.format as "PDF" | "DOCX",
        path: version.path,
        isOriginal: version.isOriginal,
        generatedFromVersionId: version.generatedFromVersionId,
      })),
  };
}

const docInclude = { versions: { include: { profile: true } } } as const;

export async function listDocuments(workspaceId: string): Promise<DocumentDto[]> {
  const documents = await prisma.document.findMany({
    where: { workspaceId },
    include: docInclude,
    orderBy: [{ parseStatus: "asc" }, { baseName: "asc" }],
  });
  return documents.map(toDocumentDto);
}

export async function getDocumentDto(workspaceId: string, id: string): Promise<DocumentDto> {
  const document = await prisma.document.findFirst({
    where: { id, workspaceId },
    include: docInclude,
  });
  if (!document) throw notFound("Document not found");
  return toDocumentDto(document);
}

async function upsertGroup(
  workspaceId: string,
  group: ScanGroup,
): Promise<{ document: DocWithVersions; outcome: "created" | "updated" | "unchanged" }> {
  // Prefer the most recently edited file as the canonical text; DOCX is the
  // editable source, but a regenerated PDF may be newer.
  const source: ScannedFile | null =
    group.pdf && group.docx
      ? group.docx.mtime > group.pdf.mtime
        ? group.docx
        : group.pdf
      : (group.pdf ?? group.docx);
  if (!source) throw new Error("Scan group has no file");

  const formats: Array<{ format: FileFormat; file: ScannedFile }> = [];
  if (group.pdf) formats.push({ format: "PDF", file: group.pdf });
  if (group.docx) formats.push({ format: "DOCX", file: group.docx });

  const existing = await prisma.document.findUnique({
    where: { workspaceId_baseName: { workspaceId, baseName: group.baseName } },
    include: docInclude,
  });

  const cached =
    existing !== null &&
    existing.parseStatus !== "FAILED" &&
    existing.versions.length === formats.length &&
    formats.every(({ format, file }) => {
      const version = existing.versions.find((candidate) => candidate.format === format);
      return (
        version?.path === file.path &&
        version.mtime === BigInt(file.mtime) &&
        version.size === file.size
      );
    }) &&
    existing.versions.some(
      (version) =>
        version.format === source.format && version.profile?.parserVersion === PARSER_VERSION,
    );

  if (cached) {
    return { document: existing, outcome: "unchanged" };
  }

  let parseStatus: DocumentDto["parseStatus"] = "PARSED";
  let parseError: string | null = null;
  let profileJson: string | null = null;

  try {
    const text = await extractText(source.path, source.format);
    if (normalizeForComparison(text).length < 40) {
      throw new Error("No readable text found in this document");
    }

    if (group.pdf && group.docx) {
      const other = source.format === "PDF" ? group.docx : group.pdf;
      const otherText = await extractText(other.path, other.format);
      if (textSimilarity(text, otherText) < DRIFT_THRESHOLD) {
        parseStatus = "DRIFTED";
      }
    }

    const parsed = parseResume(text, group.baseName);

    // Visible PDF text often says "LinkedIn | GitHub"; the URLs live in annotations.
    if (source.format === "PDF" && parsed.profile.identity.links.length === 0) {
      parsed.profile.identity.links = await extractPdfLinks(source.path).catch(() => []);
    }

    profileJson = JSON.stringify(parsed.profile);
  } catch (error) {
    parseStatus = "FAILED";
    parseError = error instanceof Error ? error.message : "Could not parse document";
  }

  const baseData = {
    kind: "RESUME",
    sourcePath: source.path,
    pdfPath: group.pdf?.path ?? null,
    docxPath: group.docx?.path ?? null,
    mtime: BigInt(source.mtime),
    size: source.size,
    parseStatus,
    parseError,
    needsReview: group.needsReview,
    pairConfidence: group.confidence,
    contentHash: profileJson
      ? createHash("sha256").update(profileJson).digest("hex")
      : null,
  };

  const document = existing
    ? await prisma.document.update({
        where: { id: existing.id },
        data: baseData,
        include: docInclude,
      })
    : await prisma.document.create({
        data: { ...baseData, workspaceId, baseName: group.baseName },
        include: docInclude,
      });

  const keepFormats = formats.map((format) => format.format);
  await prisma.documentVersion.deleteMany({
    where: { documentId: document.id, format: { notIn: keepFormats } },
  });

  const versionIds: string[] = [];
  for (const entry of formats) {
    const version = await prisma.documentVersion.upsert({
      where: { documentId_format: { documentId: document.id, format: entry.format } },
      create: {
        documentId: document.id,
        format: entry.format,
        path: entry.file.path,
        label: "base",
        isOriginal: true,
        mtime: BigInt(entry.file.mtime),
        size: entry.file.size,
      },
      update: {
        path: entry.file.path,
        mtime: BigInt(entry.file.mtime),
        size: entry.file.size,
      },
    });
    versionIds.push(version.id);

    if (profileJson && entry.format === source.format) {
      await prisma.resumeProfile.upsert({
        where: { documentVersionId: version.id },
        create: {
          documentVersionId: version.id,
          parserVersion: PARSER_VERSION,
          json: profileJson,
        },
        update: { parserVersion: PARSER_VERSION, json: profileJson, parsedAt: new Date() },
      });
    }
  }

  if (!profileJson) {
    await prisma.resumeProfile.deleteMany({
      where: { documentVersionId: { in: versionIds } },
    });
  }

  const fresh = await prisma.document.findUniqueOrThrow({
    where: { id: document.id },
    include: docInclude,
  });
  return { document: fresh, outcome: existing ? "updated" : "created" };
}

async function groupFromPaths(
  baseName: string,
  pdfPath: string | null,
  docxPath: string | null,
  needsReview = false,
  confidence = 1,
): Promise<ScanGroup> {
  async function fileFor(path: string | null, format: FileFormat): Promise<ScannedFile | null> {
    if (!path) return null;
    const info = await stat(path);
    return {
      path,
      name: path.split("/").pop() ?? path,
      baseName,
      format,
      mtime: Math.floor(info.mtimeMs),
      size: info.size,
    };
  }

  return {
    baseName,
    pdf: await fileFor(pdfPath, "PDF"),
    docx: await fileFor(docxPath, "DOCX"),
    confidence,
    needsReview,
  };
}

/**
 * Tailored copies are written under <root>/tailored/. If the candidate deletes
 * those files, drop the matching database rows so they stop appearing in the
 * tailoring history, the match list and the resume picker.
 */
export async function cleanupMissingTailoredDocuments(workspaceId: string): Promise<number> {
  const documents = await prisma.document.findMany({ where: { workspaceId } });
  const marker = `${path.sep}tailored${path.sep}`;
  let removed = 0;
  for (const document of documents) {
    const paths = [document.sourcePath, document.pdfPath, document.docxPath].filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
    if (paths.length === 0) continue;
    if (!paths.some((value) => value.includes(marker))) continue;
    if (paths.some((value) => existsSync(value))) continue;
    await prisma.document.delete({ where: { id: document.id } });
    removed += 1;
  }
  return removed;
}

export async function scanWorkspace(workspaceId: string, rootPath: string): Promise<ScanResultDto> {
  const resolved = await assertDirectory(rootPath);
  const output = await scanFolder(resolved);

  if (output.files.length === 0) {
    throw new ApiError(
      400,
      "EMPTY_FOLDER",
      "No PDF or DOCX files found in this folder — refusing to clear existing documents",
    );
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let failed = 0;
  let drifted = 0;

  for (const group of output.groups) {
    const { document, outcome } = await upsertGroup(workspaceId, group);
    if (outcome === "created") created++;
    else if (outcome === "updated") updated++;
    else unchanged++;
    if (document.parseStatus === "FAILED") failed++;
    if (document.parseStatus === "DRIFTED") drifted++;
  }

  // Reconcile: remove documents whose files no longer exist in the folder.
  // Tailored copies live under tailored/ and must survive a rescan of the root.
  const seen = output.groups.map((group) => group.baseName);
  if (output.errors.length === 0) {
    const existing = await prisma.document.findMany({ where: { workspaceId } });
    const rootPrefix = `${path.resolve(rootPath)}${path.sep}`;
    for (const document of existing) {
      if (seen.includes(document.baseName)) continue;
      const isRootFile =
        document.sourcePath.startsWith(rootPrefix) &&
        !document.sourcePath.slice(rootPrefix.length).includes(path.sep);
      if (!isRootFile) continue;
      await prisma.document.delete({ where: { id: document.id } });
    }
  }
  // A tailored copy the candidate deleted from tailored/ must not stay in the
  // history, the match list or the resume picker.
  await cleanupMissingTailoredDocuments(workspaceId);

  const items = await listDocuments(workspaceId);
  return {
    scannedFiles: output.files.length,
    ignored: output.ignored,
    documents: items.length,
    created,
    updated,
    unchanged,
    failed,
    drifted,
    items,
  };
}

export async function updateOverride(
  workspaceId: string,
  id: string,
  override: Record<string, unknown>,
): Promise<DocumentDto> {
  const document = await prisma.document.findFirst({ where: { id, workspaceId } });
  if (!document) throw notFound("Document not found");

  await prisma.document.update({
    where: { id: document.id },
    data: { overrideJson: JSON.stringify(override) },
  });
  return getDocumentDto(workspaceId, id);
}

export async function mergeDocuments(
  workspaceId: string,
  keepId: string,
  otherId: string,
): Promise<DocumentDto> {
  if (keepId === otherId) throw badRequest("Cannot merge a document with itself");

  const [keep, other] = await Promise.all([
    prisma.document.findFirst({ where: { id: keepId, workspaceId }, include: docInclude }),
    prisma.document.findFirst({ where: { id: otherId, workspaceId }, include: docInclude }),
  ]);
  if (!keep || !other) throw notFound("Document not found");

  const pdfPath = keep.pdfPath ?? other.pdfPath;
  const docxPath = keep.docxPath ?? other.docxPath;

  for (const version of other.versions) {
    const clash = keep.versions.some((existing) => existing.format === version.format);
    if (clash) {
      await prisma.resumeProfile.deleteMany({ where: { documentVersionId: version.id } });
      await prisma.documentVersion.delete({ where: { id: version.id } });
    } else {
      await prisma.documentVersion.update({
        where: { id: version.id },
        data: { documentId: keep.id },
      });
    }
  }

  await prisma.document.delete({ where: { id: other.id } });
  await prisma.document.update({
    where: { id: keep.id },
    data: { pdfPath, docxPath, needsReview: false, pairConfidence: 1 },
  });

  const group = await groupFromPaths(keep.baseName, pdfPath, docxPath);
  await upsertGroup(workspaceId, group);
  return getDocumentDto(workspaceId, keep.id);
}

export async function splitDocument(
  workspaceId: string,
  id: string,
  format: FileFormat,
): Promise<DocumentDto> {
  const document = await prisma.document.findFirst({ where: { id, workspaceId }, include: docInclude });
  if (!document) throw notFound("Document not found");

  const path = format === "PDF" ? document.pdfPath : document.docxPath;
  const otherPath = format === "PDF" ? document.docxPath : document.pdfPath;
  if (!path || !otherPath) {
    throw badRequest(`Cannot split: document does not have both PDF and DOCX versions`);
  }

  let baseName = `${document.baseName} (${format.toLowerCase()})`;
  let suffix = 2;
  while (await prisma.document.findUnique({ where: { workspaceId_baseName: { workspaceId, baseName } } })) {
    baseName = `${document.baseName} (${format.toLowerCase()} ${suffix++})`;
  }

  const splitGroup = await groupFromPaths(
    baseName,
    format === "PDF" ? path : null,
    format === "DOCX" ? path : null,
    false,
    1,
  );
  await upsertGroup(workspaceId, splitGroup);

  await prisma.document.update({
    where: { id: document.id },
    data:
      format === "PDF"
        ? { pdfPath: null }
        : { docxPath: null },
  });

  const remaining = await groupFromPaths(
    document.baseName,
    format === "PDF" ? null : document.pdfPath,
    format === "DOCX" ? null : document.docxPath,
  );
  await upsertGroup(workspaceId, remaining);

  return getDocumentDto(workspaceId, document.id);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function docxParagraph(text: string, bold = false, size = 22, spaceAfter = 80): string {
  if (!text.trim()) return "";
  return `<w:p><w:pPr><w:spacing w:after="${spaceAfter}"/></w:pPr><w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function docxHeading(text: string): string {
  if (!text.trim()) return "";
  return `<w:p><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="0F766E"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
}

function docxBullet(text: string): string {
  if (!text.trim()) return "";
  return `<w:p><w:pPr><w:ind w:left="720" w:hanging="360"/><w:spacing w:after="40"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">• ${escapeXml(text)}</w:t></w:r></w:p>`;
}

function buildDocxXml(profile: ResumeProfile): string {
  const parts: string[] = [];
  parts.push(docxParagraph(profile.identity.fullName, true, 32, 20));
  if (profile.targeting.headline) {
    parts.push(docxParagraph(profile.targeting.headline, false, 24, 20));
  }
  const contact = [
    profile.identity.email,
    profile.identity.phone,
    profile.identity.location,
    ...profile.identity.links.map((link) => link.url),
  ]
    .filter((value): value is string => Boolean(value))
    .join("  |  ");
  if (contact) parts.push(docxParagraph(contact, false, 20, 160));

  if (profile.summary) {
    parts.push(docxHeading("Summary"));
    parts.push(docxParagraph(profile.summary, false, 22, 120));
  }

  if (profile.skills.length > 0) {
    parts.push(docxHeading("Skills"));
    for (const group of profile.skills) {
      parts.push(docxParagraph(`${group.category}: ${group.items.join(", ")}`, false, 22, 60));
    }
  }

  if (profile.experience.length > 0) {
    parts.push(docxHeading("Experience"));
    for (const entry of profile.experience) {
      const range = `${entry.start ?? ""}${entry.start || entry.end ? " - " : ""}${entry.isCurrent ? "Present" : (entry.end ?? "")}`.trim();
      parts.push(docxParagraph(`${entry.title} — ${entry.company}${range ? ` (${range})` : ""}`, true, 22, 20));
      if (entry.location) parts.push(docxParagraph(entry.location, false, 20, 40));
      for (const bullet of entry.bullets) {
        parts.push(docxBullet(bullet));
      }
      parts.push(docxParagraph("", false, 22, 60));
    }
  }

  if (profile.education.length > 0) {
    parts.push(docxHeading("Education"));
    for (const entry of profile.education) {
      parts.push(docxParagraph(`${entry.degree ?? ""}${entry.field ? ` in ${entry.field}` : ""}`.trim(), true, 22, 20));
      parts.push(docxParagraph(entry.institution, false, 22, 80));
    }
  }

  if (profile.certifications.length > 0) {
    parts.push(docxHeading("Certifications"));
    for (const cert of profile.certifications) parts.push(docxBullet(cert));
    parts.push(docxParagraph("", false, 22, 60));
  }

  if (profile.languages.length > 0) {
    parts.push(docxHeading("Languages"));
    parts.push(docxParagraph(profile.languages.map((item) => `${item.language}${item.level ? ` (${item.level})` : ""}`).join(", "), false, 22, 60));
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${parts.filter(Boolean).join("\n    ")}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>
  </w:body>
</w:document>`;
}

async function generateDocx(profile: ResumeProfile): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
  );
  zip.folder("_rels")!.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="word/styles.xml"/>
</Relationships>`,
  );
  zip.folder("word")!.file("document.xml", buildDocxXml(profile));
  zip.folder("word")!.file(
    "styles.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:color w:val="1F2937"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="80" w:line="259" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
</w:styles>`,
  );
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return Buffer.from(buffer);
}

export async function exportDocumentPdf(
  workspaceId: string,
  documentId: string,
): Promise<DocumentDto> {
  const prismaDoc = await prisma.document.findFirst({
    where: { id: documentId, workspaceId },
    include: docInclude,
  });
  if (!prismaDoc) throw notFound("Document not found");

  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace?.rootPath) throw badRequest("No resume folder configured for this workspace");

  const existingPdf = prismaDoc.versions.find((version) => version.format === "PDF");
  if (existingPdf) return getDocumentDto(workspaceId, documentId);

  const docx = prismaDoc.versions.find((version) => version.format === "DOCX");
  if (!docx) throw badRequest("This document has no DOCX file to convert");

  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await convertDocxToPdf(docx.path);
  } catch {
    throw new ApiError(502, "PDF_EXPORT_FAILED", "Could not convert this resume to PDF");
  }

  let pdfPath = docx.path.replace(/\.docx$/i, ".pdf");
  let pdfCounter = 2;
  while (true) {
    try {
      await stat(pdfPath);
      pdfPath = docx.path.replace(/\.docx$/i, `__${pdfCounter}.pdf`);
      pdfCounter += 1;
    } catch {
      break;
    }
  }
  await writeFile(pdfPath, pdfBuffer);
  const pdfStat = await stat(pdfPath);

  await prisma.documentVersion.create({
    data: {
      documentId,
      format: "PDF",
      path: pdfPath,
      label: docx.label,
      isOriginal: false,
      generatedFromVersionId: docx.id,
      jobId: docx.jobId,
      mtime: BigInt(Math.floor(pdfStat.mtimeMs)),
      size: pdfStat.size,
    },
  });
  await prisma.document.update({
    where: { id: documentId },
    data: { pdfPath },
  });

  return getDocumentDto(workspaceId, documentId);
}

export async function listTailoredDocuments(
  workspaceId: string,
  documentId: string,
): Promise<DocumentDto[]> {
  let base = await prisma.document.findFirst({
    where: { id: documentId, workspaceId },
    include: { versions: true },
  });
  if (!base) throw notFound("Document not found");

  // Allow passing either the original resume or one of its tailored copies.
  const derivedVersion = base.versions.find((version) => version.generatedFromVersionId);
  if (derivedVersion?.generatedFromVersionId) {
    const sourceVersion = await prisma.documentVersion.findUnique({
      where: { id: derivedVersion.generatedFromVersionId },
      select: { documentId: true },
    });
    if (sourceVersion?.documentId) {
      const sourceDoc = await prisma.document.findFirst({
        where: { id: sourceVersion.documentId, workspaceId },
        include: { versions: true },
      });
      if (sourceDoc) base = sourceDoc;
    }
  }

  const baseVersionIds = base.versions.map((version) => version.id);
  if (baseVersionIds.length === 0) return [];

  const tailoredVersions = await prisma.documentVersion.findMany({
    where: { generatedFromVersionId: { in: baseVersionIds } },
    select: { documentId: true },
  });
  const tailoredIds = [...new Set(tailoredVersions.map((version) => version.documentId))];
  if (tailoredIds.length === 0) return [];

  const docs = await prisma.document.findMany({
    where: { id: { in: tailoredIds }, workspaceId },
    include: docInclude,
    orderBy: { createdAt: "desc" },
  });
  const result: DocumentDto[] = [];
  for (const doc of docs) {
    result.push(await getDocumentDto(workspaceId, doc.id));
  }
  return result;
}

export async function tailorDocument(
  workspaceId: string,
  documentId: string,
  input: { jobId: string; versionId?: string },
): Promise<{
  document: DocumentDto;
  versionId: string;
  diff: {
    summary?: { before: string; after: string };
    bullets: Array<{
      experienceIndex: number;
      title: string;
      company: string;
      before: string[];
      after: string[];
    }>;
    skillsReordered: boolean;
  };
}> {
  const prismaDoc = await prisma.document.findFirst({
    where: { id: documentId, workspaceId },
    include: docInclude,
  });
  if (!prismaDoc) throw notFound("Document not found");

  const baseDto = await getDocumentDto(workspaceId, documentId);
  if (!baseDto.profile) {
    throw badRequest("This resume has no parsed profile yet; rescan it in Settings");
  }

  const job = await prisma.job.findFirst({ where: { id: input.jobId, workspaceId } });
  if (!job) throw notFound("Job not found");

  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace?.rootPath) throw badRequest("No resume folder configured for this workspace");

  const baseVersion =
    (input.versionId
      ? prismaDoc.versions.find((version) => version.id === input.versionId)
      : prismaDoc.versions.find((version) => version.profile)) ?? null;

  let aiResult: Awaited<ReturnType<typeof tailorProfileWithAi>>;
  try {
    aiResult = await tailorProfileWithAi(baseDto.profile, job);
  } catch (error) {
    throw new ApiError(502, "AI_UNAVAILABLE", `Resume tailoring failed: ${safeReason(error)}`);
  }

  const tailoredProfile = structuredClone(baseDto.profile) as ResumeProfile;
  const bulletDiffs: Array<{
    experienceIndex: number;
    title: string;
    company: string;
    before: string[];
    after: string[];
  }> = [];

  for (const item of aiResult.experience) {
    const experience = tailoredProfile.experience[item.index];
    if (!experience) continue;
    const before = [...experience.bullets];
    experience.bullets = item.bullets.slice(0, 8);
    bulletDiffs.push({
      experienceIndex: item.index,
      title: experience.title,
      company: experience.company,
      before,
      after: experience.bullets,
    });
  }

  tailoredProfile.summary = aiResult.summary;

  let skillsReordered = false;
  if (aiResult.skillsPriority.length > 0) {
    const priority = new Map(
      aiResult.skillsPriority.map((skill, index) => [skill.toLowerCase(), index]),
    );
    for (const group of tailoredProfile.skills) {
      const before = [...group.items];
      group.items = [...group.items].sort((left, right) => {
        const leftIndex = priority.get(left.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        const rightIndex = priority.get(right.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        if (leftIndex !== rightIndex) return leftIndex - rightIndex;
        return 0;
      });
      if (group.items.some((value, index) => value !== before[index])) {
        skillsReordered = true;
      }
    }
  }

  let validatedProfile: ResumeProfile;
  try {
    validatedProfile = ResumeProfileSchema.parse(tailoredProfile);
  } catch (error) {
    throw new ApiError(502, "AI_UNAVAILABLE", `Resume tailoring failed: ${safeReason(error)}`);
  }

  const summaryDiff =
    baseDto.profile.summary !== validatedProfile.summary
      ? { before: baseDto.profile.summary, after: validatedProfile.summary }
      : undefined;

  const tailoredDir = path.join(workspace.rootPath, "tailored");
  await mkdir(tailoredDir, { recursive: true });

  const date = new Date().toISOString().slice(0, 10);
  const safeCompany = job.company
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "job";
  let fileName = `${prismaDoc.baseName}__tailored__${safeCompany}__${date}.docx`;
  let filePath = path.join(tailoredDir, fileName);
  let counter = 2;
  while (true) {
    try {
      await stat(filePath);
      fileName = `${prismaDoc.baseName}__tailored__${safeCompany}__${date}__${counter}.docx`;
      filePath = path.join(tailoredDir, fileName);
      counter += 1;
    } catch {
      break;
    }
  }

  const buffer = await generateDocx(validatedProfile);
  await writeFile(filePath, buffer);
  const info = await stat(filePath);

  // Best-effort PDF copy for applications that ask for PDF. A conversion
  // failure must not lose the tailored DOCX.
  let pdfPath: string | null = null;
  let pdfInfo: { mtimeMs: number; size: number } | null = null;
  try {
    const pdfBuffer = await convertDocxToPdf(filePath);
    pdfPath = filePath.replace(/\.docx$/i, ".pdf");
    let pdfCounter = 2;
    while (true) {
      try {
        await stat(pdfPath);
        pdfPath = filePath.replace(/\.docx$/i, `__${pdfCounter}.pdf`);
        pdfCounter += 1;
      } catch {
        break;
      }
    }
    await writeFile(pdfPath, pdfBuffer);
    const pdfStat = await stat(pdfPath);
    pdfInfo = { mtimeMs: pdfStat.mtimeMs, size: pdfStat.size };
  } catch {
    pdfPath = null;
  }

  const createdDoc = await prisma.document.create({
    data: {
      workspaceId,
      kind: "RESUME",
      baseName: `${prismaDoc.baseName} (tailored for ${job.company})`,
      sourcePath: filePath,
      pdfPath,
      docxPath: filePath,
      mtime: BigInt(Math.floor(info.mtimeMs)),
      size: info.size,
      parseStatus: "PARSED",
      parseError: null,
      needsReview: true,
      pairConfidence: 1,
      contentHash: createHash("sha256").update(JSON.stringify(validatedProfile)).digest("hex"),
    },
    include: docInclude,
  });

  const version = await prisma.documentVersion.create({
    data: {
      documentId: createdDoc.id,
      format: "DOCX",
      path: filePath,
      label: `tailored:${job.company}`.slice(0, 80),
      isOriginal: false,
      generatedFromVersionId: baseVersion?.id ?? null,
      jobId: job.id,
      mtime: BigInt(Math.floor(info.mtimeMs)),
      size: info.size,
    },
  });

  await prisma.resumeProfile.create({
    data: {
      documentVersionId: version.id,
      parserVersion: PARSER_VERSION,
      json: JSON.stringify(validatedProfile),
    },
  });

  if (pdfPath && pdfInfo) {
    await prisma.documentVersion.create({
      data: {
        documentId: createdDoc.id,
        format: "PDF",
        path: pdfPath,
        label: `tailored:${job.company}`.slice(0, 80),
        isOriginal: false,
        generatedFromVersionId: version.id,
        jobId: job.id,
        mtime: BigInt(Math.floor(pdfInfo.mtimeMs)),
        size: pdfInfo.size,
      },
    });
  }

  const fresh = await getDocumentDto(workspaceId, createdDoc.id);
  return {
    document: fresh,
    versionId: version.id,
    diff: {
      summary: summaryDiff,
      bullets: bulletDiffs,
      skillsReordered,
    },
  };
}
