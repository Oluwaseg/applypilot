import { Router } from "express";
import { AnswerTemplateCreateSchema } from "@applypilot/validators";
import { requireWorkspace } from "../../middleware/workspace.js";
import {
  createAnswerTemplate,
  deleteAnswerTemplate,
  listAnswerTemplates,
} from "../autofill/templates.js";

export const answerTemplatesRouter = Router();

answerTemplatesRouter.use(requireWorkspace);

answerTemplatesRouter.get("/", async (req, res, next) => {
  try {
    res.json({ items: await listAnswerTemplates(req.workspace!.id) });
  } catch (error) {
    next(error);
  }
});

answerTemplatesRouter.post("/", async (req, res, next) => {
  try {
    const body = AnswerTemplateCreateSchema.parse(req.body ?? {});
    res.status(201).json(await createAnswerTemplate(req.workspace!.id, body));
  } catch (error) {
    next(error);
  }
});

answerTemplatesRouter.delete("/:id", async (req, res, next) => {
  try {
    await deleteAnswerTemplate(req.workspace!.id, req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
