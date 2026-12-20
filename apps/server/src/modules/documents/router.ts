import { Router } from "express";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { sep } from "node:path";
import {
  ConfigureFolderSchema,
  DocumentOverrideSchema,
  MergeDocumentsSchema,
  SplitDocumentSchema,
  TailorResumeSchema,
} from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { badRequest, forbidden, notFound } from "../../lib/errors.js";
import { requireWorkspace } from "../../middleware/workspace.js";
import {
  getDocumentDto,
  listDocuments,
  listTailoredDocuments,
  mergeDocuments,
  scanWorkspace,
  splitDocument,
  tailorDocument,
  exportDocumentPdf,
  updateOverride,
} from "./service.js";

export const documentsRouter = Router();

documentsRouter.use(requireWorkspace);

documentsRouter.get("/", async (req, res, next) => {
  try {
    res.json({ items: await listDocuments(req.workspace!.id) });
  } catch (error) {
    next(error);
  }
});

documentsRouter.post("/scan", async (req, res, next) => {
  try {
    const workspace = req.workspace!;
    if (!workspace.rootPath) {
      throw badRequest("No resume folder configured for this workspace");
    }
    res.json(await scanWorkspace(workspace.id, workspace.rootPath));
  } catch (error) {
    next(error);
  }
});

documentsRouter.get("/:id", async (req, res, next) => {
  try {
    res.json(await getDocumentDto(req.workspace!.id, req.params.id));
  } catch (error) {
    next(error);
  }
});

/**
 * Serves the selected version's bytes for a file input. The version must belong
 * to the requesting workspace and resolve inside the configured resume folder.
 */
documentsRouter.get("/:id/file", async (req, res, next) => {
  try {
    const workspace = req.workspace!;
    const document = await prisma.document.findFirst({
      where: { id: req.params.id, workspaceId: workspace.id },
      include: { versions: true },
    });
    if (!document) throw notFound("Document not found");

    if (!workspace.rootPath) {
      throw badRequest("No resume folder configured for this workspace");
    }

    const wanted = String(req.query.format ?? "").toUpperCase();
    const version =
      document.versions.find((candidate) => candidate.format === wanted) ??
      document.versions.find((candidate) => candidate.format === "PDF") ??
      document.versions[0];
    if (!version) throw notFound("No file for this document");

    const [root, path] = await Promise.all([
      realpath(workspace.rootPath),
      realpath(version.path),
    ]);
    if (path !== root && !path.startsWith(`${root}${sep}`)) {
      throw forbidden("FILE_OUTSIDE_ROOT", "Document is outside the resume folder");
    }

    const info = await stat(path);
    const mime =
      version.format === "PDF"
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Length", String(info.size));
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(path.split(sep).pop() ?? "resume")}"`,
    );
    createReadStream(path).pipe(res);
  } catch (error) {
    next(error);
  }
});

documentsRouter.patch("/:id/override", async (req, res, next) => {
  try {
    const body = DocumentOverrideSchema.parse(req.body ?? {});
    res.json(await updateOverride(req.workspace!.id, req.params.id, body.override));
  } catch (error) {
    next(error);
  }
});

documentsRouter.post("/merge", async (req, res, next) => {
  try {
    const body = MergeDocumentsSchema.parse(req.body ?? {});
    res.json(await mergeDocuments(req.workspace!.id, body.keepId, body.otherId));
  } catch (error) {
    next(error);
  }
});

documentsRouter.post("/:id/split", async (req, res, next) => {
  try {
    const body = SplitDocumentSchema.parse(req.body ?? {});
    res.json(await splitDocument(req.workspace!.id, req.params.id, body.format));
  } catch (error) {
    next(error);
  }
});

documentsRouter.post("/:id/export-pdf", async (req, res, next) => {
  try {
    res.json(await exportDocumentPdf(req.workspace!.id, req.params.id));
  } catch (error) {
    next(error);
  }
});

documentsRouter.get("/:id/tailored", async (req, res, next) => {
  try {
    res.json({ items: await listTailoredDocuments(req.workspace!.id, req.params.id) });
  } catch (error) {
    next(error);
  }
});

documentsRouter.post("/:id/tailor", async (req, res, next) => {
  try {
    const body = TailorResumeSchema.parse(req.body ?? {});
    res.json(
      await tailorDocument(req.workspace!.id, req.params.id, {
        jobId: body.jobId,
        versionId: body.versionId,
      }),
    );
  } catch (error) {
    next(error);
  }
});
