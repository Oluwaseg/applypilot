import { Router } from "express";
import {
  CaptureJobSchema,
  RequirementsRequestSchema,
  SelectDocumentSchema,
} from "@applypilot/validators";
import { requireWorkspace } from "../../middleware/workspace.js";
import {
  getLatestMatch,
  getRequirements,
  runMatch,
  selectDocument,
} from "../matching/service.js";
import { captureJob, getJob, listJobs } from "./service.js";

export const jobsRouter = Router();

jobsRouter.use(requireWorkspace);

jobsRouter.get("/", async (req, res, next) => {
  try {
    res.json({ items: await listJobs(req.workspace!.id) });
  } catch (error) {
    next(error);
  }
});

jobsRouter.post("/capture", async (req, res, next) => {
  try {
    const body = CaptureJobSchema.parse(req.body ?? {});
    const result = await captureJob(req.workspace!.id, body);
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    next(error);
  }
});

jobsRouter.get("/:id/requirements", async (req, res, next) => {
  try {
    res.json(await getRequirements(req.workspace!.id, req.params.id, "auto", false));
  } catch (error) {
    next(error);
  }
});

jobsRouter.post("/:id/requirements", async (req, res, next) => {
  try {
    const body = RequirementsRequestSchema.parse(req.body ?? {});
    res.json(
      await getRequirements(req.workspace!.id, req.params.id, body.mode, body.refresh),
    );
  } catch (error) {
    next(error);
  }
});

jobsRouter.get("/:id/match", async (req, res, next) => {
  try {
    res.json({ run: await getLatestMatch(req.workspace!.id, req.params.id) });
  } catch (error) {
    next(error);
  }
});

jobsRouter.post("/:id/match", async (req, res, next) => {
  try {
    res.status(201).json(await runMatch(req.workspace!.id, req.params.id));
  } catch (error) {
    next(error);
  }
});

jobsRouter.post("/:id/select", async (req, res, next) => {
  try {
    const body = SelectDocumentSchema.parse(req.body ?? {});
    res.json(await selectDocument(req.workspace!.id, req.params.id, body.documentId));
  } catch (error) {
    next(error);
  }
});

jobsRouter.get("/:id", async (req, res, next) => {
  try {
    res.json(await getJob(req.workspace!.id, req.params.id));
  } catch (error) {
    next(error);
  }
});
