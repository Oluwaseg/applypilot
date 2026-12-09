import { readFile } from "node:fs/promises";
import JSZip from "jszip";

export type FileFormat = "PDF" | "DOCX";

export async function extractText(path: string, format: FileFormat): Promise<string> {
  return format === "PDF" ? extractPdfText(path) : extractDocxText(path);
}

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfAnnotation {
  url?: string;
}

export interface ExtractedLink {
  label: string;
  url: string;
}

/** Reads hyperlink annotations from a PDF, since visible text may only say "LinkedIn". */
export async function extractPdfLinks(path: string): Promise<ExtractedLink[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await readFile(path));
  const task = pdfjs.getDocument({ data, useWorkerFetch: false, disableFontFace: true, verbosity: 0 });

  const doc = await task.promise;
  try {
    const links: ExtractedLink[] = [];
    const seen = new Set<string>();

    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const annotations = (await page.getAnnotations({ intent: "display" })) as PdfAnnotation[];
      for (const annotation of annotations) {
        const url = annotation.url;
        if (!url || !/linkedin\.com|github\.com|gitlab\.com/i.test(url)) continue;

        const normalized = normalizeLink(url);
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        links.push({ label: labelForLink(normalized), url: `https://${normalized}` });
      }
    }
    return links;
  } finally {
    await task.destroy();
  }
}

function normalizeLink(url: string): string {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
    .replace(/\?.*$/, "");
}

function labelForLink(url: string): string {
  if (/linkedin\.com/i.test(url)) return "linkedin";
  if (/github\.com/i.test(url)) return "github";
  return "website";
}

async function extractPdfText(path: string): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(await readFile(path));

  const task = pdfjs.getDocument({
    data,
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0,
  });

  const doc = await task.promise;
  try {
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();

      let line = "";
      for (const rawItem of content.items) {
        const item = rawItem as PdfTextItem;
        if (typeof item.str !== "string") continue;
        line += item.str;
        if (item.hasEOL) {
          lines.push(line);
          line = "";
        }
      }
      if (line.length > 0) lines.push(line);
    }
    return lines.map((line) => line.replace(/\s+$/, "")).join("\n");
  } finally {
    await task.destroy();
  }
}

async function extractDocxText(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(await readFile(path));
  const entry = zip.file("word/document.xml");
  if (!entry) {
    throw new Error("DOCX has no word/document.xml — not a valid Word document");
  }

  const xml = await entry.async("string");
  return xml
    .replace(/<w:tab[^>]*\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lowercase alphanumeric-only form, used for drift comparison and hashing. */
export function normalizeForComparison(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function textSimilarity(a: string, b: string): number {
  const left = new Set(normalizeForComparison(a).split(" ").filter(Boolean));
  const right = new Set(normalizeForComparison(b).split(" ").filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;

  let shared = 0;
  for (const token of left) if (right.has(token)) shared++;

  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}
