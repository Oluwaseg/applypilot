import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import type {
  Document,
  DocumentVersion,
  ResumeProfile as ResumeProfileRow,
} from "@prisma/client";
import type { DocumentDto, ScanResultDto } from "@applypilot/shared-types";
import type { ResumeProfile } from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { assertDirectory } from "../../lib/directory.js";
import { ApiError, badRequest, notFound } from "../../lib/errors.js";
import { extractText, extractPdfLinks, normalizeForComparison, textSimilarity, type FileFormat } from "./extract.js";
import { PARSER_VERSION, parseResume } from "./parse.js";
import { scanFolder, type ScanGroup, type ScannedFile } from "./scanner.js";

type VersionWithProfile = DocumentVersion & { profile: ResumeProfileRow | null };
type DocWithVersions = Document & { versions: VersionWithProfile[] };

// Same-person resume variants share most vocabulary, so a loose threshold
// misses real drift. True DOCX/PDF pairs score ≈0.998; different tailored
// versions score ≈0.96.
const DRIFT_THRESHOLD = 0.995;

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
  const seen = output.groups.map((group) => group.baseName);
  if (output.errors.length === 0) {
    await prisma.document.deleteMany({
      where: { workspaceId, baseName: { notIn: seen } },
    });
  }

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
