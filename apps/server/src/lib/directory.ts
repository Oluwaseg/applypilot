import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { ApiError, badRequest } from "./errors.js";

/** Validates that a path is an absolute, existing directory and returns its resolved form. */
export async function assertDirectory(path: string): Promise<string> {
  if (!isAbsolute(path)) {
    throw badRequest("Folder path must be absolute", { path });
  }
  const resolved = resolve(path);
  try {
    const info = await stat(resolved);
    if (!info.isDirectory()) throw badRequest("Path is not a directory", { path: resolved });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "FOLDER_NOT_FOUND", `Folder not found: ${resolved}`);
  }
  return resolved;
}
