import { Router } from "express";
import { APP_VERSION } from "@applypilot/constants";

export const healthRouter = Router();

const startedAt = Date.now();

healthRouter.get("/", (_req, res) => {
  res.json({
    ok: true,
    version: APP_VERSION,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
  });
});
