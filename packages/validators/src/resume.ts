import { z } from "zod";

export const ResumeLinkSchema = z.object({
  label: z.string(),
  url: z.string(),
});

export const ResumeIdentitySchema = z.object({
  fullName: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  links: z.array(ResumeLinkSchema),
  workAuthorization: z.string().nullable(),
  remotePreference: z.string().nullable(),
});

export const ResumeTargetingSchema = z.object({
  headline: z.string().nullable(),
  targetRoles: z.array(z.string()),
});

export const ResumeSkillGroupSchema = z.object({
  category: z.string(),
  items: z.array(z.string()),
});

export const ResumeExperienceSchema = z.object({
  title: z.string(),
  company: z.string(),
  location: z.string().nullable(),
  /** YYYY-MM */
  start: z.string().nullable(),
  /** YYYY-MM, or null when current */
  end: z.string().nullable(),
  isCurrent: z.boolean(),
  bullets: z.array(z.string()),
});

export const ResumeEducationSchema = z.object({
  institution: z.string(),
  degree: z.string().nullable(),
  field: z.string().nullable(),
  location: z.string().nullable(),
  notes: z.array(z.string()),
});

export const ResumeLanguageSchema = z.object({
  language: z.string(),
  level: z.string().nullable(),
});

export const ResumeDerivedSchema = z.object({
  totalYears: z.number(),
  titlesHeld: z.array(z.string()),
  companies: z.array(z.string()),
  skillVocabulary: z.array(z.string()),
});

export const ResumeProfileSchema = z.object({
  identity: ResumeIdentitySchema,
  targeting: ResumeTargetingSchema,
  summary: z.string(),
  skills: z.array(ResumeSkillGroupSchema),
  experience: z.array(ResumeExperienceSchema),
  education: z.array(ResumeEducationSchema),
  languages: z.array(ResumeLanguageSchema),
  certifications: z.array(z.string()),
  derived: ResumeDerivedSchema,
});

export type ResumeProfile = z.infer<typeof ResumeProfileSchema>;
export type ResumeExperience = z.infer<typeof ResumeExperienceSchema>;
export type ResumeSkillGroup = z.infer<typeof ResumeSkillGroupSchema>;
export type ResumeEducation = z.infer<typeof ResumeEducationSchema>;
export type ResumeLanguage = z.infer<typeof ResumeLanguageSchema>;

export const ConfigureFolderSchema = z.object({
  rootPath: z.string().trim().min(1).max(4096),
});

export type ConfigureFolderInput = z.infer<typeof ConfigureFolderSchema>;

/**
 * Manual corrections on top of a parsed profile. Shallow-merged per top-level
 * section at read time; the underlying parse is never overwritten.
 */
export const DocumentOverrideSchema = z.object({
  override: z.record(z.unknown()),
});

export const MergeDocumentsSchema = z.object({
  keepId: z.string().min(1),
  otherId: z.string().min(1),
});

export const SplitDocumentSchema = z.object({
  format: z.enum(["PDF", "DOCX"]),
});

/**
 * Answers the candidate typed in Settings (salary expectation, EEO
 * self-identification). Empty string means "not answered".
 */
export const TailorResumeSchema = z.object({
  jobId: z.string().min(1),
  versionId: z.string().min(1).optional(),
});

export type TailorResumeInput = z.infer<typeof TailorResumeSchema>;

export const SavedAnswersSchema = z.object({
  salaryExpectation: z.string().trim().max(120).default(""),
  gender: z.string().trim().max(120).default(""),
  hispanicLatino: z.string().trim().max(120).default(""),
  raceEthnicity: z.string().trim().max(120).default(""),
  veteranStatus: z.string().trim().max(120).default(""),
  sexualOrientation: z.string().trim().max(120).default(""),
  transgender: z.string().trim().max(120).default(""),
  disability: z.string().trim().max(120).default(""),
  website: z.string().trim().max(200).default(""),
  coverLetter: z.string().trim().max(8000).default(""),
});

export type SavedAnswers = z.infer<typeof SavedAnswersSchema>;
