import { z } from "zod";

export const JOB_SOURCES = ["greenhouse", "generic", "manual"] as const;

export const JobSourceSchema = z.enum(JOB_SOURCES);

export type JobSource = (typeof JOB_SOURCES)[number];

/**
 * What the page extractor (or the manual form) produces. Title and company may
 * be blank here so a failed extraction still travels to the popup as a draft;
 * saving requires both via CaptureJobSchema.
 */
export const JobSnapshotSchema = z.object({
  url: z.string().trim().url("A valid page URL is required").max(2048),
  title: z.string().trim().max(300).default(""),
  company: z.string().trim().max(200).default(""),
  location: z.string().trim().max(200).nullish(),
  employmentType: z.string().trim().max(120).nullish(),
  descriptionText: z.string().max(200_000).default(""),
  externalJobId: z.string().trim().max(200).nullish(),
  source: JobSourceSchema.default("manual"),
});

export type JobSnapshotInput = z.infer<typeof JobSnapshotSchema>;

export const CaptureJobSchema = JobSnapshotSchema.extend({
  title: z.string().trim().min(1, "Job title is required").max(300),
  company: z.string().trim().min(1, "Company name is required").max(200),
});

export type CaptureJobInput = z.infer<typeof CaptureJobSchema>;
