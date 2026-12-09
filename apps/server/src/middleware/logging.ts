import type { RequestHandler } from "express";

/**
 * Logs method, path, status and duration.
 * Never logs query strings, bodies, headers or tokens — those can contain
 * client personal data or credentials.
 */
export const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = performance.now();
  res.on("finish", () => {
    const durationMs = (performance.now() - startedAt).toFixed(1);
    const path = req.path;
    console.log(
      `${req.method} ${path} ${res.statusCode} ${durationMs}ms`,
    );
  });
  next();
};
