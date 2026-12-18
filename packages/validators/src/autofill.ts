import { z } from "zod";

export const FIELD_TAGS = ["input", "select", "textarea", "contenteditable"] as const;
export type FieldTag = (typeof FIELD_TAGS)[number];

export const FieldOptionSchema = z.object({
  value: z.string().max(500),
  label: z.string().max(500),
});

export type FieldOptionInput = z.infer<typeof FieldOptionSchema>;

export const FormFieldSchema = z.object({
  fieldId: z.string().trim().min(1).max(80),
  tag: z.enum(FIELD_TAGS),
  type: z.string().trim().max(40).default("text"),
  name: z.string().trim().max(200).default(""),
  id: z.string().trim().max(200).default(""),
  label: z.string().trim().max(500).default(""),
  placeholder: z.string().trim().max(500).default(""),
  ariaLabel: z.string().trim().max(500).default(""),
  autocomplete: z.string().trim().max(100).default(""),
  required: z.boolean().default(false),
  options: z.array(FieldOptionSchema).max(200).default([]),
  accept: z.string().trim().max(200).default(""),
});

export type FormFieldInput = z.infer<typeof FormFieldSchema>;

export const PageNotesSchema = z.object({
  iframeCount: z.number().int().min(0).max(500).default(0),
  unsupportedShadowRoots: z.number().int().min(0).max(500).default(0),
});

export type PageNotesInput = z.infer<typeof PageNotesSchema>;

export const AutofillPlanRequestSchema = z.object({
  jobId: z.string().trim().min(1).max(64).nullish(),
  documentId: z.string().trim().min(1).max(64),
  fields: z.array(FormFieldSchema).max(400),
  page: PageNotesSchema.default({ iframeCount: 0, unsupportedShadowRoots: 0 }),
});

export type AutofillPlanRequestInput = z.infer<typeof AutofillPlanRequestSchema>;

export const AnswerTemplateCreateSchema = z.object({
  questionPattern: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(4000),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  approved: z.boolean().default(false),
});

export type AnswerTemplateCreateInput = z.infer<typeof AnswerTemplateCreateSchema>;
