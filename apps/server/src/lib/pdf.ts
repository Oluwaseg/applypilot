import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/**
 * Converts a DOCX file to PDF with LibreOffice in a temporary directory.
 * Returns the PDF bytes. Throws when LibreOffice is missing or conversion fails.
 */
export async function convertDocxToPdf(docxPath: string): Promise<Buffer> {
  const workDir = await mkdtemp(path.join(tmpdir(), "ap-pdf-"));
  try {
    const profileDir = path.join(workDir, "profile");
    await run(
      "soffice",
      [
        "--headless",
        `-env:UserInstallation=file://${profileDir}`,
        "--convert-to",
        "pdf",
        "--outdir",
        workDir,
        docxPath,
      ],
      { timeout: 60_000 },
    );
    const base = path.basename(docxPath).replace(/\.docx$/i, ".pdf");
    return await readFile(path.join(workDir, base));
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
