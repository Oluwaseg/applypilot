import { basename } from "node:path";
import type {
  AutofillCountsDto,
  AutofillFieldPlanDto,
  AutofillFileDto,
  AutofillPlanDto,
  AutofillUnresolvedDto,
} from "@applypilot/shared-types";
import type { AutofillPlanRequestInput, FormFieldInput } from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { getDocumentDto } from "../documents/service.js";
import { interpretAmbiguousFields, type DraftContext } from "./ai.js";
import {
  fieldText,
  matchFieldRule,
  questionText,
  resolveCandidateValues,
  resolveOption,
} from "./rules.js";
import { findAnswerTemplate } from "./templates.js";

const NON_FILLABLE_TYPES = new Set([
  "hidden",
  "submit",
  "button",
  "reset",
  "image",
  "search",
]);

function labelFor(field: FormFieldInput): string {
  return (
    field.label ||
    field.ariaLabel ||
    field.placeholder ||
    field.name ||
    field.id ||
    field.type ||
    field.tag
  ).slice(0, 200);
}

function isQuestion(field: FormFieldInput): boolean {
  if (field.tag === "textarea" || field.tag === "contenteditable") return true;
  return /(why|describe|tell us|tell me|cover letter|additional|comment|question|explain|what interests)/i.test(
    fieldText(field),
  );
}

function isResumeField(field: FormFieldInput): boolean {
  return /resume|cv|curriculum|attach|upload/i.test(fieldText(field)) ||
    /resume|cv|pdf|doc/i.test(field.accept);
}

function pickFileField(fields: FormFieldInput[]): FormFieldInput | null {
  const fileFields = fields.filter(
    (field) => field.tag === "input" && field.type === "file",
  );
  if (fileFields.length === 0) return null;
  return fileFields.find(isResumeField) ?? fileFields[0] ?? null;
}

function selectFile(
  document: Awaited<ReturnType<typeof getDocumentDto>>,
): AutofillFileDto | null {
  const version =
    document.versions.find((candidate) => candidate.format === "PDF") ??
    document.versions.find((candidate) => candidate.format === "DOCX") ??
    null;
  if (!version) return null;
  const mime =
    version.format === "PDF"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return {
    documentId: document.id,
    versionId: version.id,
    fileName: basename(version.path),
    mime,
    downloadPath: `/documents/${encodeURIComponent(document.id)}/file?format=${version.format}`,
  };
}

interface Entry {
  plan: AutofillFieldPlanDto;
}

export async function planAutofill(
  workspaceId: string,
  input: AutofillPlanRequestInput,
): Promise<AutofillPlanDto> {
  const document = await getDocumentDto(workspaceId, input.documentId);
  if (!document.profile) {
    throw badRequest("This resume has no parsed profile yet; rescan it in Settings");
  }

  const job = input.jobId
    ? await prisma.job.findFirst({ where: { id: input.jobId, workspaceId } })
    : null;
  if (input.jobId && !job) throw notFound("Job not found");

  const values = resolveCandidateValues(document.profile);
  const warnings: string[] = [];
  const entries = new Map<string, Entry>();
  const unresolved = new Map<string, AutofillUnresolvedDto>();
  const usedTemplates = new Set<string>();
  const ambiguous: FormFieldInput[] = [];
  const fileField = pickFileField(input.fields);
  const file = selectFile(document);

  const setUnresolved = (field: FormFieldInput): void => {
    unresolved.set(field.fieldId, {
      fieldId: field.fieldId,
      label: labelFor(field),
      type: field.type,
      required: field.required,
    });
  };

  for (const field of input.fields) {
    if (field.tag === "input" && NON_FILLABLE_TYPES.has(field.type)) continue;

    if (fileField?.fieldId === field.fieldId) {
      if (!file) {
        setUnresolved(field);
        continue;
      }
      entries.set(field.fieldId, {
        plan: {
          fieldId: field.fieldId,
          label: labelFor(field),
          type: "file",
          required: field.required,
          value: file.fileName,
          source: "rules",
          requiresReview: false,
          matchedField: "resumeFile",
        },
      });
      continue;
    }

    if (field.tag === "input" && field.type === "file") {
      setUnresolved(field);
      continue;
    }

    // Checkboxes are left for the user: pre-ticking consent or eligibility is
    // exactly the kind of silent action this tool must not take.
    if (field.tag === "input" && field.type === "checkbox") {
      setUnresolved(field);
      continue;
    }

    const rule = matchFieldRule(field);
    if (rule && !rule.ambiguous) {
      const raw = values[rule.field];
      let value: string | null = raw || null;
      if (value && (field.tag === "select" || field.type === "radio")) {
        value = resolveOption(field.options, value);
      }
      if (value) {
        entries.set(field.fieldId, {
          plan: {
            fieldId: field.fieldId,
            label: labelFor(field),
            type: field.type,
            required: field.required,
            value,
            source: "rules",
            requiresReview: false,
            matchedField: rule.field,
          },
        });
        continue;
      }
    }

    const template = await findAnswerTemplate(workspaceId, questionText(field));
    if (template) {
      let value: string | null = template.template.answer;
      if (field.tag === "select" || field.type === "radio") {
        value = resolveOption(field.options, value);
      }
      if (value) {
        usedTemplates.add(template.template.id);
        entries.set(field.fieldId, {
          plan: {
            fieldId: field.fieldId,
            label: labelFor(field),
            type: field.type,
            required: field.required,
            value,
            source: "template",
            requiresReview: false,
            matchedField: "answerTemplate",
          },
        });
        continue;
      }
    }

    if (
      field.tag === "input" &&
      NON_FILLABLE_TYPES.has(field.type)
    ) {
      setUnresolved(field);
      continue;
    }

    ambiguous.push(field);
  }

  if (ambiguous.length > 0) {
    const settings = await prisma.workspaceSettings.findUnique({
      where: { workspaceId },
    });
    if (settings?.aiEnabled ?? true) {
      const context: DraftContext = {
        jobTitle: job?.title ?? null,
        jobCompany: job?.company ?? null,
        headline: document.profile.targeting.headline,
        summary: document.profile.summary,
        currentTitle: values.currentTitle,
        currentCompany: values.currentCompany,
        skills: [
          ...new Set([
            ...document.profile.skills.flatMap((group) => group.items),
            ...document.profile.derived.skillVocabulary,
          ]),
        ],
      };

      try {
        const guesses = await interpretAmbiguousFields(
          ambiguous.slice(0, 30),
          context,
        );
        const byId = new Map(ambiguous.map((field) => [field.fieldId, field]));
        for (const guess of guesses) {
          const field = byId.get(guess.fieldId);
          if (!field) continue;

          if (guess.fieldKey) {
            let value = values[guess.fieldKey] || null;
            if (value && (field.tag === "select" || field.type === "radio")) {
              value = resolveOption(field.options, value);
            }
            if (value) {
              entries.set(field.fieldId, {
                plan: {
                  fieldId: field.fieldId,
                  label: labelFor(field),
                  type: field.type,
                  required: field.required,
                  value,
                  source: "ai",
                  requiresReview: true,
                  matchedField: guess.fieldKey,
                },
              });
              unresolved.delete(field.fieldId);
              continue;
            }
          }

          if (guess.value && isQuestion(field)) {
            let value: string | null = guess.value.slice(0, 1500);
            if (field.tag === "select" || field.type === "radio") {
              value = resolveOption(field.options, value);
            }
            if (value) {
              entries.set(field.fieldId, {
                plan: {
                  fieldId: field.fieldId,
                  label: labelFor(field),
                  type: field.type,
                  required: field.required,
                  value,
                  source: "ai",
                  requiresReview: true,
                  matchedField: "answerDraft",
                },
              });
              unresolved.delete(field.fieldId);
            }
          }
        }
      } catch {
        warnings.push("AI field suggestions were unavailable; ambiguous fields were left empty");
      }
    } else {
      warnings.push("AI is disabled for this workspace; ambiguous fields were left empty");
    }
  }

  for (const field of ambiguous) {
    if (!entries.has(field.fieldId)) setUnresolved(field);
  }

  if (usedTemplates.size > 0) {
    await prisma.answerTemplate.updateMany({
      where: { workspaceId, id: { in: [...usedTemplates] } },
      data: { lastUsedAt: new Date() },
    });
  }

  if (input.page.iframeCount > 0) {
    warnings.push(
      `${input.page.iframeCount} embedded frame${input.page.iframeCount === 1 ? "" : "s"} were not inspected; fill those manually`,
    );
  }
  if (input.page.unsupportedShadowRoots > 0) {
    warnings.push(
      `${input.page.unsupportedShadowRoots} closed shadow root${input.page.unsupportedShadowRoots === 1 ? "" : "s"} could not be inspected`,
    );
  }
  if (fileField && !file) {
    warnings.push("This resume has no file to upload");
  }

  const fields = input.fields.flatMap((field) => {
    const entry = entries.get(field.fieldId);
    return entry ? [entry.plan] : [];
  });
  const unresolvedFields = [...unresolved.values()];
  const counts: AutofillCountsDto = {
    total: fields.length + unresolvedFields.length,
    filled: fields.filter((field) => !field.requiresReview).length,
    needsReview: fields.filter((field) => field.requiresReview).length,
    unresolved: unresolvedFields.length,
    requiredUnresolved: unresolvedFields.filter((field) => field.required).length,
  };

  return {
    documentId: document.id,
    fields,
    unresolved: unresolvedFields,
    counts,
    file,
    warnings,
  };
}
