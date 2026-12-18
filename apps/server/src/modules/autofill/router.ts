import { Router } from "express";
import { AutofillPlanRequestSchema } from "@applypilot/validators";
import { requireWorkspace } from "../../middleware/workspace.js";
import { planAutofill } from "./service.js";

export const autofillRouter = Router();

autofillRouter.use(requireWorkspace);

autofillRouter.post("/plan", async (req, res, next) => {
  try {
    const body = AutofillPlanRequestSchema.parse(req.body ?? {});
    res.json(await planAutofill(req.workspace!.id, body));
  } catch (error) {
    next(error);
  }
});
