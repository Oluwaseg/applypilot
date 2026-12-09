export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const unauthorized = (message = "Missing or invalid workspace token"): ApiError =>
  new ApiError(401, "UNAUTHORIZED", message);

export const forbidden = (code: string, message: string): ApiError =>
  new ApiError(403, code, message);

export const badRequest = (message: string, details?: unknown): ApiError =>
  new ApiError(400, "BAD_REQUEST", message, details);

export const notFound = (message = "Not found"): ApiError =>
  new ApiError(404, "NOT_FOUND", message);
