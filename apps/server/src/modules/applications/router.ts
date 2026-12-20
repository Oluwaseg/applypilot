import { Router } from "express";
import { ApplicationUpdateSchema } from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { requireWorkspace } from "../../middleware/workspace.js";
import { getApplication, listApplications, upsertApplication } from "./service.js";

export const applicationsRouter = Router();

applicationsRouter.use(requireWorkspace);

applicationsRouter.get("/", async (req, res, next) => {
  try {
    res.json({ items: await listApplications(req.workspace!.id) });
  } catch (error) {
    next(error);
  }
});

applicationsRouter.get("/job/:jobId", async (req, res, next) => {
  try {
    const application = await getApplication(req.workspace!.id, req.params.jobId);
    if (!application) throw notFound("Application not found");
    res.json(application);
  } catch (error) {
    next(error);
  }
});

applicationsRouter.put("/job/:jobId", async (req, res, next) => {
  try {
    const body = ApplicationUpdateSchema.parse(req.body ?? {});
    res.json(await upsertApplication(req.workspace!.id, req.params.jobId, body));
  } catch (error) {
    next(error);
  }
});
