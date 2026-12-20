import express from "express";
import cors, { type CorsOptions } from "cors";
import { API_BASE_PATH, WORKSPACE_TOKEN_HEADER } from "@applypilot/constants";
import { env } from "./config/env.js";
import { requestLogger } from "./middleware/logging.js";
import { errorHandler } from "./middleware/error.js";
import { healthRouter } from "./modules/health/router.js";
import { workspacesRouter } from "./modules/workspaces/router.js";
import { documentsRouter } from "./modules/documents/router.js";
import { jobsRouter } from "./modules/jobs/router.js";
import { autofillRouter } from "./modules/autofill/router.js";
import { answerTemplatesRouter } from "./modules/autofill/templates-router.js";
import { applicationsRouter } from "./modules/applications/router.js";

function isAllowedOrigin(origin: string | undefined): boolean {
  // Non-browser clients (curl, tests) send no Origin header.
  if (!origin) return true;
  if (env.extensionOrigin) return origin === env.extensionOrigin;
  // Chrome extension pages are the only browser origins allowed by default.
  return origin.startsWith("chrome-extension://");
}

const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Deny by omitting headers rather than throwing: the request still gets a
    // normal response, the browser simply blocks it.
    callback(null, isAllowedOrigin(origin));
  },
  methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", WORKSPACE_TOKEN_HEADER],
  maxAge: 600,
};

export function createApp() {
  const app = express();
  app.disable("x-powered-by");

  app.use(cors(corsOptions));
  app.use(express.json({ limit: "1mb" }));
  app.use(requestLogger);

  app.use(`${API_BASE_PATH}/health`, healthRouter);
  app.use(`${API_BASE_PATH}/workspaces`, workspacesRouter);
  app.use(`${API_BASE_PATH}/documents`, documentsRouter);
  app.use(`${API_BASE_PATH}/jobs`, jobsRouter);
  app.use(`${API_BASE_PATH}/autofill`, autofillRouter);
  app.use(`${API_BASE_PATH}/answer-templates`, answerTemplatesRouter);
  app.use(`${API_BASE_PATH}/applications`, applicationsRouter);

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Endpoint not found" },
    });
  });

  app.use(errorHandler);
  return app;
}
