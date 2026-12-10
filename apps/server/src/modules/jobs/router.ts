import { Router } from "express";
import { CaptureJobSchema } from "@applypilot/validators";
import { requireWorkspace } from "../../middleware/workspace.js";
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

jobsRouter.get("/:id", async (req, res, next) => {
  try {
    res.json(await getJob(req.workspace!.id, req.params.id));
  } catch (error) {
    next(error);
  }
});
