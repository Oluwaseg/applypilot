import { z } from "zod";

export * from "./resume.js";
export * from "./job.js";
export * from "./requirements.js";
export * from "./autofill.js";
export * from "./application.js";

export const RegisterWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Workspace name is required")
    .max(80, "Workspace name is too long"),
});

export type RegisterWorkspaceInput = z.infer<typeof RegisterWorkspaceSchema>;

export const WorkspaceSettingsSchema = z.object({
  dailyLimit: z.number().int().min(0).max(100),
  requireApproval: z.boolean(),
  aiEnabled: z.boolean(),
  matchThreshold: z.number().int().min(0).max(100),
  timezone: z.string().min(1),
});

export const WorkspaceSettingsUpdateSchema = WorkspaceSettingsSchema.partial();

export const WorkspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rootPath: z.string().nullable(),
  createdAt: z.string().min(1),
  settings: WorkspaceSettingsSchema.nullable(),
});

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

export const WorkspaceTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "Invalid workspace token format");
