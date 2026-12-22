import { Router } from "express";
import {
  ConfigureFolderSchema,
  RegisterWorkspaceSchema,
  SavedAnswersSchema,
  WorkspaceSettingsUpdateSchema,
  WorkspaceTokenSchema,
} from "@applypilot/validators";
import { WORKSPACE_TOKEN_HEADER } from "@applypilot/constants";
import { requireWorkspace } from "../../middleware/workspace.js";
import { badRequest } from "../../lib/errors.js";
import {
  createAnswerSet,
  deleteAnswerSet,
  exportWorkspace,
  getSavedAnswers,
  importWorkspace,
  listAnswerSets,
  registerWorkspace,
  setActiveAnswerSet,
  setRootPath,
  setSavedAnswers,
  updateSettings,
} from "./service.js";
import { toWorkspaceDto } from "./dto.js";
import { pickFolder } from "../../lib/folderPicker.js";

export const workspacesRouter = Router();

workspacesRouter.post("/", async (req, res, next) => {
  try {
    const headerToken = req.header(WORKSPACE_TOKEN_HEADER);
    const token = WorkspaceTokenSchema.safeParse(headerToken);
    if (!token.success) {
      throw badRequest("Missing or malformed workspace token");
    }

    const body = RegisterWorkspaceSchema.parse(req.body ?? {});
    const result = await registerWorkspace(token.data, body.name);
    res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
});

workspacesRouter.get("/me", requireWorkspace, (req, res) => {
  res.json(toWorkspaceDto(req.workspace!));
});

workspacesRouter.get("/me/answers", requireWorkspace, async (req, res, next) => {
  try {
    res.json(await getSavedAnswers(req.workspace!.id));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.put("/me/answers", requireWorkspace, async (req, res, next) => {
  try {
    const body = SavedAnswersSchema.parse(req.body ?? {});
    res.json(await setSavedAnswers(req.workspace!.id, body));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.get("/me/answer-sets", requireWorkspace, async (req, res, next) => {
  try {
    res.json(await listAnswerSets(req.workspace!.id));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.put("/me/answer-sets/active", requireWorkspace, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name) throw badRequest("Answer set name is required");
    res.json(await setActiveAnswerSet(req.workspace!.id, name));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.post("/me/answer-sets", requireWorkspace, async (req, res, next) => {
  try {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name) throw badRequest("Answer set name is required");
    const answers = req.body?.answers;
    res.status(201).json(await createAnswerSet(req.workspace!.id, name, answers));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.delete("/me/answer-sets/:name", requireWorkspace, async (req, res, next) => {
  try {
    const name = req.params.name;
    if (!name) throw badRequest("Answer set name is required");
    res.json(await deleteAnswerSet(req.workspace!.id, name));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.put("/me/folder", requireWorkspace, async (req, res, next) => {
  try {
    const body = ConfigureFolderSchema.parse(req.body ?? {});
    res.json(await setRootPath(req.workspace!.id, body.rootPath));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.post("/me/pick-folder", requireWorkspace, async (req, res, next) => {
  try {
    req.setTimeout(0);
    const path = await pickFolder();
    res.json({ path });
  } catch (error) {
    next(error);
  }
});

workspacesRouter.put("/me/settings", requireWorkspace, async (req, res, next) => {
  try {
    const body = WorkspaceSettingsUpdateSchema.parse(req.body ?? {});
    res.json(await updateSettings(req.workspace!.id, body));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.get("/me/export", requireWorkspace, async (req, res, next) => {
  try {
    res.json(await exportWorkspace(req.workspace!.id));
  } catch (error) {
    next(error);
  }
});

workspacesRouter.post("/me/import", requireWorkspace, async (req, res, next) => {
  try {
    res.json(await importWorkspace(req.workspace!.id, (req.body ?? {}) as Record<string, unknown>));
  } catch (error) {
    next(error);
  }
});
