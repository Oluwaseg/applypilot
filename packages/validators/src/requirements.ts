import { z } from "zod";

export const RequirementItemSchema = z.object({
  label: z.string().trim().min(1).max(200),
  category: z.string().trim().max(80).default(""),
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
});

export type RequirementItemInput = z.infer<typeof RequirementItemSchema>;

export const JobRequirementsSchema = z.object({
  title: z.string().trim().max(300).default(""),
  company: z.string().trim().max(200).default(""),
  seniority: z.string().trim().max(80).nullish(),
  minYears: z.number().int().min(0).max(60).nullish(),
  domain: z.string().trim().max(120).default(""),
  mustHave: z.array(RequirementItemSchema).max(40).default([]),
  niceToHave: z.array(RequirementItemSchema).max(40).default([]),
  responsibilities: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  keywords: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
});

export type JobRequirementsInput = z.infer<typeof JobRequirementsSchema>;

export const REQUIREMENT_MODES = ["auto", "rules", "ai"] as const;
export const RequirementModeSchema = z.enum(REQUIREMENT_MODES);
export type RequirementMode = (typeof REQUIREMENT_MODES)[number];

export const RequirementsRequestSchema = z.object({
  mode: RequirementModeSchema.default("auto"),
  refresh: z.boolean().default(false),
});

export type RequirementsRequestInput = z.infer<typeof RequirementsRequestSchema>;

export const SelectDocumentSchema = z.object({
  documentId: z.string().trim().min(1).max(64),
});

export type SelectDocumentInput = z.infer<typeof SelectDocumentSchema>;
