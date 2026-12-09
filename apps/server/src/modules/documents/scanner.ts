import { readdir, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { extractText, textSimilarity, type FileFormat } from "./extract.js";

export interface ScannedFile {
  path: string;
  name: string;
  /** Filename without extension. */
  baseName: string;
  format: FileFormat;
  /** Epoch milliseconds, floored. */
  mtime: number;
  size: number;
}

export interface ScanGroup {
  baseName: string;
  pdf: ScannedFile | null;
  docx: ScannedFile | null;
  /** 1 = exact stem match, lower values are heuristic. */
  confidence: number;
  needsReview: boolean;
}

export interface ScanOutput {
  groups: ScanGroup[];
  files: ScannedFile[];
  ignored: number;
  errors: string[];
}

const AUTO_PAIR = 0.85;
const REVIEW_PAIR = 0.66;
const CONTENT_REVIEW = 0.85;
const STEM_FOR_CONTENT = 0.35;

function normalizeStem(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(resume|cv|final|updated|copy|new|latest)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const left = new Set(a.split(" ").filter(Boolean));
  const right = new Set(b.split(" ").filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;
  return shared / (left.size + right.size - shared);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const insert = (current[j - 1] ?? 0) + 1;
      const remove = (previous[j] ?? 0) + 1;
      const replace = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(insert, remove, replace);
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

export function stemSimilarity(a: string, b: string): number {
  const left = normalizeStem(a);
  const right = normalizeStem(b);
  if (!left || !right) return 0;

  const jaccard = tokenJaccard(left, right);
  const edit = 1 - levenshtein(left, right) / Math.max(left.length, right.length);
  return Math.max(jaccard, edit * 0.95);
}

function makeGroup(file: ScannedFile): ScanGroup {
  return {
    baseName: file.baseName,
    pdf: file.format === "PDF" ? file : null,
    docx: file.format === "DOCX" ? file : null,
    confidence: 1,
    needsReview: false,
  };
}

export async function scanFolder(rootPath: string): Promise<ScanOutput> {
  const entries = await readdir(rootPath, { withFileTypes: true });
  const files: ScannedFile[] = [];
  const errors: string[] = [];
  let ignored = 0;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const extension = extname(entry.name).toLowerCase();
    if (extension !== ".pdf" && extension !== ".docx") {
      ignored++;
      continue;
    }

    const fullPath = join(rootPath, entry.name);
    try {
      const info = await stat(fullPath);
      files.push({
        path: fullPath,
        name: entry.name,
        baseName: entry.name.slice(0, -extension.length),
        format: extension === ".pdf" ? "PDF" : "DOCX",
        mtime: Math.floor(info.mtimeMs),
        size: info.size,
      });
    } catch (error) {
      errors.push(`${entry.name}: ${error instanceof Error ? error.message : "stat failed"}`);
    }
  }

  // 1. Exact stem pairing.
  const exact = new Map<string, ScanGroup>();
  for (const file of files) {
    const key = file.baseName.toLowerCase();
    const existing = exact.get(key);

    if (!existing) {
      exact.set(key, makeGroup(file));
      continue;
    }

    const slot = file.format === "PDF" ? "pdf" : "docx";
    if (!existing[slot]) {
      existing[slot] = file;
    } else {
      // Same stem, same format (e.g. "cv.pdf" and "CV.pdf"): keep as separate documents.
      exact.set(`${key}::${file.format}::${file.path}`, makeGroup(file));
    }
  }

  const groups = Array.from(exact.values());

  // 2. Fuzzy stem pairing for files that are still alone.
  const singles = groups.filter((group) => !(group.pdf && group.docx));
  const candidates: Array<{ pdf: ScanGroup; docx: ScanGroup; score: number }> = [];

  for (const pdfGroup of singles.filter((group) => group.pdf)) {
    for (const docxGroup of singles.filter((group) => group.docx)) {
      const score = stemSimilarity(pdfGroup.baseName, docxGroup.baseName);
      if (score >= REVIEW_PAIR) candidates.push({ pdf: pdfGroup, docx: docxGroup, score });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const used = new Set<ScanGroup>();
  const merged: ScanGroup[] = [];
  for (const candidate of candidates) {
    if (used.has(candidate.pdf) || used.has(candidate.docx)) continue;
    used.add(candidate.pdf);
    used.add(candidate.docx);

    merged.push({
      baseName: candidate.pdf.baseName,
      pdf: candidate.pdf.pdf,
      docx: candidate.docx.docx,
      confidence: Math.round(candidate.score * 100) / 100,
      needsReview: candidate.score < AUTO_PAIR,
    });
  }

  // 3. Content similarity for remaining opposite-format singles.
  const remainingPdfs = singles.filter((group) => group.pdf && !used.has(group));
  const remainingDocxs = singles.filter((group) => group.docx && !used.has(group));

  if (remainingPdfs.length > 0 && remainingDocxs.length > 0) {
    for (const pdfGroup of remainingPdfs) {
      if (used.has(pdfGroup)) continue;
      const pdfFile = pdfGroup.pdf!;
      let pdfText: string;
      try {
        pdfText = await extractText(pdfFile.path, "PDF");
      } catch {
        continue;
      }

      for (const docxGroup of remainingDocxs) {
        if (used.has(docxGroup)) continue;
        if (stemSimilarity(pdfGroup.baseName, docxGroup.baseName) < STEM_FOR_CONTENT) continue;

        const docxFile = docxGroup.docx!;
        try {
          const docxText = await extractText(docxFile.path, "DOCX");
          const similarity = textSimilarity(pdfText, docxText);
          if (similarity >= CONTENT_REVIEW) {
            used.add(pdfGroup);
            used.add(docxGroup);
            merged.push({
              baseName: pdfGroup.baseName,
              pdf: pdfFile,
              docx: docxFile,
              confidence: Math.round(similarity * 100) / 100,
              needsReview: true,
            });
            break;
          }
        } catch {
          // ignore unreadable candidate
        }
      }
    }
  }

  const finalGroups = [
    ...groups.filter((group) => group.pdf && group.docx && !used.has(group)),
    ...merged,
    ...singles.filter((group) => !used.has(group)),
  ];

  return { groups: finalGroups, files, ignored, errors };
}
