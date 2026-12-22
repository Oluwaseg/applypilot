import { z } from "zod";

export const ApplicationUpdateSchema = z.object({
  status: z
    .enum(["SAVED", "APPLIED", "INTERVIEW", "OFFER", "REJECTED", "WITHDRAWN"])
    .optional(),
  documentId: z.string().min(1).nullable().optional(),
  appliedAt: z.string().datetime().nullable().optional(),
  interviewAt: z.string().datetime().nullable().optional(),
  followUpAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});

export type ApplicationUpdateInput = z.infer<typeof ApplicationUpdateSchema>;
