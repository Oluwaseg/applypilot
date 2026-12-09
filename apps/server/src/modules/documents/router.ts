import { Router } from "express";
import {
  ConfigureFolderSchema,
  DocumentOverrideSchema,
  MergeDocumentsSchema,
  SplitDocumentSchema,
} from "@applypilot/validators";
import { requireWorkspace } from "../../middleware/workspace.js";
import { badRequest } from "../../lib/errors.js";
import {
  getDocumentDto,
  listDocuments,
  mergeDocuments,
  scanWorkspace,
  splitDocument,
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
