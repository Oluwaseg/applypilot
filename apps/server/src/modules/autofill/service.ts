import { basename } from "node:path";
import type {
  AutofillCountsDto,
  AutofillFieldPlanDto,
  AutofillFileDto,
  AutofillPlanDto,
  AutofillUnresolvedDto,
} from "@applypilot/shared-types";
import {
  SavedAnswersSchema,
  type AutofillPlanRequestInput,
  type FormFieldInput,
  type SavedAnswers,
} from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { badRequest, notFound } from "../../lib/errors.js";
import { getDocumentDto } from "../documents/service.js";
import { interpretAmbiguousFields, type AiFieldGuess, type DraftContext } from "./ai.js";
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
    questionText(field),
  );
}

/**
 * Legal attestations, work authorization, compensation expectations, EEO
 * demographics, clearances, certifications and relocation availability are
 * facts the profile does not contain. Never let an AI guess turn into a
 * false legal/demographic declaration; the user fills these in themselves.
 */
function isManualFactField(field: FormFieldInput): boolean {
  const text = fieldText(field);
  return (
    /(salary|compensation|pay expectation|desired (pay|salary)|hourly rate|expected pay)/i.test(text) ||
    /(gender|race|ethnic|hispanic|latino|veteran|disability|pronoun|sexual orientation)/i.test(text) ||
    /\b(age|date of birth|birth date|dob)\b/i.test(text) ||
    /((communities|community)\b.{0,40}\bbelong|self[- ]identif|affinity group|employee resource group|demographic)/i.test(text) ||
    /(criminal|felony|convicted|background check|security clearance)/i.test(text) ||
    /(falsification|affirm all|accurate and complete)/i.test(text) ||
    /(^|\b)i (am|understand|confirm|certify|affirm|acknowledge|agree)\b/i.test(text)
  );
}

/**
 * Yes/no experience questions such as "Do you have 10+ years of experience?"
 * are answered from the profile's computed years of experience.
 */
function inferYearsAnswer(field: FormFieldInput, values: Record<string, string>): string | null {
  const text = questionText(field);
  if (!/\byears?\b/i.test(text)) return null;
  if (!/(experience|exp\b)/i.test(text) && !/how many years/i.test(text)) return null;
  const years = Number(values.yearsExperience);
  if (!Number.isFinite(years) || years <= 0) return null;
  const threshold = /(\d+)\s*\+?\s*(?:or more\s*)?years?/i.exec(text);
  if (threshold) {
    const needed = Number(threshold[1]);
    if (Number.isFinite(needed)) return years >= needed ? "Yes" : "No";
  }
  if (/how many years/i.test(text)) return String(Math.round(years));
  return null;
}

/**
 * Common yes/no dropdown questions (eligibility, sponsorship, office presence,
 * previous employment) get a sensible default answer. The candidate reviews
 * these before anything is applied to the form.
 */
function inferChoiceDefault(field: FormFieldInput, values: Record<string, string>): string | null {
  if (!isChoiceField(field)) return null;
  const text = questionText(field);
  // First-person declarations are left for the candidate, except work
  // authorization and confirmation statements, which get a review-flagged default.
  if (/(^|\b)i (am|understand|confirm|certify|affirm|acknowledge|agree)\b/i.test(text)) {
    if (/(authoriz|eligible to work|work permit|right to work)/i.test(text)) {
      return values.workAuthorization || "Yes";
    }
    if (/(affirm|accurate|acknowledge|certify|understand|agree|confirm)/i.test(text)) {
      return "Yes";
    }
    return null;
  }
  if (
    /(authoriz|eligible to work|legally (allowed|able) to work|work permit|right to work)/i.test(
      text,
    ) &&
    !/(sponsor|visa)/i.test(text)
  ) {
    return values.workAuthorization || "Yes";
  }
  if (/(sponsor|visa)/i.test(text) && /(require|need|sponsor)/i.test(text)) return "No";
  if (/(location of your candidacy|candidacy location|country of (residence|candidacy))/i.test(text)) {
    return values.country || values.location || null;
  }
  if (
    /(relocat|in-office|on-site|onsite|in person|report (full time|to the office)|commut|hybrid)/i.test(
      text,
    )
  ) {
    return "Yes";
  }
  if (/(previously worked|worked (for|at)|relatives?|currently work for|employee of)/i.test(text)) {
    return "No";
  }
  return null;
}

/**
 * Answers the candidate saved in Settings (salary expectation and voluntary
 * EEO self-identification). These are the candidate's own words, so they are
 * not guessed and not flagged for review.
 */
type SavedAnswerKind = "gender" | "yesno" | "race" | "orientation" | "text";

/**
 * Forms word the same self-identification answer in different ways:
 * "Male" vs "Man", "I am not a protected veteran" vs "No". These variants
 * are only tried after the saved answer itself fails to match an option, so
 * the candidate's own wording always wins when the form uses it.
 */
function savedAnswerVariants(answer: string, kind: SavedAnswerKind): string[] {
  const value = answer.trim().toLowerCase();
  if (!value) return [];
  const variants: string[] = [];
  const add = (...items: string[]) => variants.push(...items);

  const decline =
    /(decline|prefer not|wish to answer|don't wish|do not wish|not to answer|not to disclose|rather not)/.test(
      value,
    );
  if (decline) {
    add(
      "Decline to self-identify",
      "I don't wish to answer",
      "I prefer not to answer",
      "Prefer not to answer",
      "Decline",
      "Not disclosed",
    );
    return variants;
  }

  if (kind === "gender") {
    add("Male", "Man", "Female", "Woman", "Non-binary", "Nonbinary");
  } else if (kind === "race") {
    add(
      "Black or African American",
      "Black",
      "African American",
      "Black/African American",
    );
  } else if (kind === "orientation") {
    add("Heterosexual", "Straight", "Gay", "Lesbian", "Gay or Lesbian", "Bisexual");
  } else if (kind === "yesno") {
    const negative =
      /(^no\b)|(\bnot\b)|(\bnever\b)|(\bdo not\b)|(\bdon't\b)|(\bnone\b)/.test(value) &&
      !/^non/.test(value);
    if (negative) {
      add(
        "No",
        "I am not a veteran",
        "Not a veteran",
        "I am not a protected veteran",
        "I do not have a disability",
        "No, I do not have a disability",
        "I am not Hispanic or Latino",
        "Not Hispanic or Latino",
        "I am not transgender",
      );
    } else {
      add(
        "Yes",
        "I am a veteran",
        "I am a protected veteran",
        "I am Hispanic or Latino",
        "I do have a disability",
        "Yes, I have a disability",
        "I am transgender",
      );
    }
  }
  return variants;
}

function inferSavedAnswer(
  field: FormFieldInput,
  answers: SavedAnswers,
): { value: string; matchedField: string } | null {
  const text = questionText(field);
  const choice = isChoiceField(field);
  const pick = (answer: string, matchedField: string, kind: SavedAnswerKind = "yesno") => {
    if (!answer) return null;
    if (!choice) return { value: answer, matchedField };
    // Multi-select groups and button groups must match the saved answer
    // closely; a loose match could tick "Veteran" for a non-veteran.
    const strict = field.type === "checkbox-group" || field.type === "button-group";
    const direct = resolveOption(field.options, answer, strict);
    if (direct) return { value: direct, matchedField };
    for (const candidate of savedAnswerVariants(answer, kind)) {
      const value = resolveOption(field.options, candidate, strict);
      if (value) return { value, matchedField };
    }
    return null;
  };
  if (/(salary|compensation|pay expectation|desired (pay|salary)|expected pay|hourly rate)/i.test(text)) {
    return pick(answers.salaryExpectation, "savedSalary");
  }
  if (/sexual orientation|\blgbtq?\b/i.test(text)) {
    return pick(answers.sexualOrientation, "savedOrientation", "orientation");
  }
  if (/transgender/i.test(text)) {
    return pick(answers.transgender, "savedTransgender", "yesno");
  }
  if (/disabilit|chronic condition|substantially limits one or more/i.test(text)) {
    return pick(answers.disability, "savedDisability", "yesno");
  }
  if (/\bgender\b|\bsex\b/i.test(text) && !/(sexual orientation)/i.test(text)) {
    return pick(answers.gender, "savedGender", "gender");
  }
  if (/hispanic|latino/i.test(text)) {
    return pick(answers.hispanicLatino, "savedHispanic", "yesno");
  }
  if (/\bveteran\b|armed forces|military service/i.test(text)) {
    return pick(answers.veteranStatus, "savedVeteran", "yesno");
  }
  if (/\brace\b|racial|ethnicity|\bethnic\b/i.test(text)) {
    return pick(answers.raceEthnicity, "savedRace", "race");
  }
  if (
    /^(personal )?(website|web site|portfolio|site|url)\b/i.test(text.trim()) &&
    !/(company|linkedin|github|job)/i.test(text)
  ) {
    return pick(answers.website, "savedWebsite", "text");
  }
  if (/cover (letter|note)|letter of (application|interest)/i.test(text)) {
    return pick(answers.coverLetter, "savedCoverLetter", "text");
  }
  return null;
}

function isChoiceField(field: FormFieldInput): boolean {
  return (
    field.tag === "select" ||
    field.type === "radio" ||
    field.type === "select-one" ||
    field.type === "select-multiple" ||
    field.type === "checkbox-group" ||
    field.type === "button-group"
  );
}

function canApplyAiValue(field: FormFieldInput): boolean {
  return (
    isQuestion(field) ||
    isChoiceField(field) ||
    field.tag === "textarea" ||
    field.tag === "contenteditable" ||
    field.type === "textarea" ||
    /\?/.test(labelFor(field))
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
  // Some forms (Ashby) have an extra "autofill from resume" upload box above
  // the real Resume field. Prefer the field named like a resume, required,
  // and never a cover-letter box.
  const score = (field: FormFieldInput): number => {
    const own = [field.label, field.name, field.id, field.ariaLabel].join(" ");
    let value = 0;
    if (/resume|curriculum|\bcv\b/i.test(own)) value += 10;
    if (/cover/i.test(own)) value -= 10;
    if (field.required) value += 2;
    if (isResumeField(field)) value += 1;
    return value;
  };
  return [...fileFields].sort((left, right) => score(right) - score(left))[0] ?? null;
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
  const settings = await prisma.workspaceSettings.findUnique({ where: { workspaceId } });
  let savedAnswers: SavedAnswers = {
    salaryExpectation: "",
    gender: "",
    hispanicLatino: "",
    raceEthnicity: "",
    veteranStatus: "",
    sexualOrientation: "",
    transgender: "",
    disability: "",
    website: "",
    coverLetter: "",
  };
  if (settings?.answersJson) {
    try {
      const parsed = SavedAnswersSchema.safeParse(JSON.parse(settings.answersJson));
      if (parsed.success) savedAnswers = parsed.data;
    } catch {
      // Ignore malformed saved answers; fields stay unresolved.
    }
  }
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
      // Optional helper uploads such as Ashby's "Autofill from resume" box are
      // not application requirements; do not list them as gaps.
      if (!field.required && /autofill|quick apply|parse (your )?resume/i.test(fieldText(field))) {
        continue;
      }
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
      if (value && isChoiceField(field)) {
        value = resolveOption(field.options, value);
        // A dropdown labelled "What is your location?" often lists countries.
        if (!value && rule.field === "location" && values.country) {
          value = resolveOption(field.options, values.country);
        }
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

    const inferredYears = inferYearsAnswer(field, values);
    if (inferredYears) {
      let value: string | null = inferredYears;
      if (isChoiceField(field)) {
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
            matchedField: "yearsExperience",
          },
        });
        continue;
      }
    }

    const inferredChoice = inferChoiceDefault(field, values);
    if (inferredChoice) {
      const value = resolveOption(field.options, inferredChoice) ?? (field.options.length === 0 ? inferredChoice : null);
      if (value) {
        entries.set(field.fieldId, {
          plan: {
            fieldId: field.fieldId,
            label: labelFor(field),
            type: field.type,
            required: field.required,
            value,
            source: "rules",
            requiresReview: true,
            matchedField: "questionDefault",
          },
        });
        continue;
      }
    }

    const savedAnswer = inferSavedAnswer(field, savedAnswers);
    if (savedAnswer) {
      entries.set(field.fieldId, {
        plan: {
          fieldId: field.fieldId,
          label: labelFor(field),
          type: field.type,
          required: field.required,
          value: savedAnswer.value,
          source: "rules",
          requiresReview: false,
          matchedField: savedAnswer.matchedField,
          confidence: 1,
        },
      });
      continue;
    }

    const template = await findAnswerTemplate(workspaceId, questionText(field));
    if (template) {
      let value: string | null = template.template.answer;
      if (isChoiceField(field)) {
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
            confidence: template.score / 3,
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

    if (isManualFactField(field)) {
      setUnresolved(field);
      continue;
    }

    ambiguous.push(field);
  }

  if (ambiguous.length > 0) {
    if (settings?.aiEnabled ?? true) {
      const context: DraftContext = {
        jobTitle: job?.title ?? null,
        jobCompany: job?.company ?? null,
        headline: document.profile.targeting.headline,
        summary: document.profile.summary,
        currentTitle: values.currentTitle,
        currentCompany: values.currentCompany,
        location: values.location,
        workAuthorization: values.workAuthorization,
        yearsExperience: values.yearsExperience,
        skills: [
          ...new Set([
            ...document.profile.skills.flatMap((group) => group.items),
            ...document.profile.derived.skillVocabulary,
          ]),
        ],
      };

      try {
        const aiStartedAt = Date.now();
        // Split into small batches and run them concurrently: the router's
        // latency dominates, and one big prompt is both slow and less reliable.
        const batches: FormFieldInput[][] = [];
        for (let index = 0; index < ambiguous.length; index += 8) {
          batches.push(ambiguous.slice(index, index + 8));
        }

        const results = await Promise.allSettled(
          batches.map((batch) => interpretAmbiguousFields(batch, context)),
        );

        const guesses = results.flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        );

        // A failed batch usually comes from one long or malformed reply. Retry
        // it in smaller pieces while the plan request still has time, so one
        // bad reply does not leave a whole group of questions empty.
        const failedBatches = results.flatMap((result, index) =>
          result.status === "rejected" ? [batches[index]!] : [],
        );
        let retryFailed = false;
        if (failedBatches.length > 0 && Date.now() - aiStartedAt < 30000) {
          const retries = failedBatches.flatMap((batch) => {
            const pieces: FormFieldInput[][] = [];
            for (let index = 0; index < batch.length; index += 4) {
              pieces.push(batch.slice(index, index + 4));
            }
            return pieces;
          });
          const retryResults = await Promise.allSettled(
            retries.map((batch) =>
              interpretAmbiguousFields(batch, context, {
                attempts: 1,
                timeoutMs: 12000,
                deadlineAt: aiStartedAt + 41000,
              }),
            ),
          );
          const failedPieces: FormFieldInput[][] = [];
          retryResults.forEach((result, index) => {
            if (result.status === "fulfilled") guesses.push(...result.value);
            else failedPieces.push(retries[index]!);
          });
          // One last pass, one question at a time: a single short prompt is
          // the most likely to come back as valid JSON from a free router.
          if (failedPieces.length > 0 && Date.now() - aiStartedAt < 38000) {
            const singleFields = failedPieces.flat();
            const singleResults = await Promise.allSettled(
              singleFields.map((field) =>
                interpretAmbiguousFields([field], context, {
                  attempts: 1,
                  timeoutMs: 10000,
                  deadlineAt: aiStartedAt + 44000,
                }),
              ),
            );
            for (const result of singleResults) {
              if (result.status === "fulfilled") guesses.push(...result.value);
              else retryFailed = true;
            }
          } else {
            retryFailed = true;
          }
        } else if (failedBatches.length > 0) {
          retryFailed = true;
        }

        if (retryFailed) {
          warnings.push(
            "Some AI field suggestions were unavailable; those questions were left empty",
          );
        }

        const guessById = new Map<string, AiFieldGuess>();
        for (const guess of guesses) {
          if (!guessById.has(guess.fieldId)) guessById.set(guess.fieldId, guess);
        }
        const byId = new Map(ambiguous.map((field) => [field.fieldId, field]));
        for (const guess of guessById.values()) {
          const field = byId.get(guess.fieldId);
          if (!field) continue;

          if (guess.fieldKey) {
            let value = values[guess.fieldKey] || null;
            if (value && isChoiceField(field)) {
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

          if (guess.value && canApplyAiValue(field)) {
            let value: string | null = guess.value.slice(0, 1500);
            if (isChoiceField(field)) {
              value = resolveOption(field.options, value, field.type === "checkbox-group");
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
