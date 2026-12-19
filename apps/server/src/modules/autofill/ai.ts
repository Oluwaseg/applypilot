import { CANDIDATE_FIELDS, type CandidateField } from "@applypilot/constants";
import { z } from "zod";
import type { FormFieldInput } from "@applypilot/validators";
import { env } from "../../config/env.js";

const GuessSchema = z.object({
  fieldId: z.string().min(1).max(80),
  fieldKey: z.string().max(40).nullish(),
  value: z.string().max(1500).nullish(),
});

const ResponseSchema = z.object({
  fields: z.array(GuessSchema).max(60),
});

export interface AiFieldGuess {
  fieldId: string;
  fieldKey: CandidateField | null;
  value: string | null;
}

export interface DraftContext {
  jobTitle?: string | null;
  jobCompany?: string | null;
  headline?: string | null;
  summary?: string | null;
  currentTitle?: string | null;
  currentCompany?: string | null;
  location?: string | null;
  workAuthorization?: string | null;
  yearsExperience?: string | null;
  skills: string[];
}

const SYSTEM_PROMPT = `You help label job application form fields for one candidate.
Return ONLY JSON: {"fields":[{"fieldId":"...","fieldKey":"...","value":null}]}

- fieldKey must be one of the allowed candidate keys, or null.
- Use fieldKey for identity/contact fields where the value is already known.
- Use value for open questions (e.g. "Why do you want this role?") and for
  yes/no or choice questions (dropdowns). Base the answer on the candidate
  context.
- For dropdowns, return one exact option label from the field's options.
- You may answer work authorization, visa sponsorship, relocation, in-office
  availability, certifications and years-of-experience questions with the
  answer that best fits the candidate's profile. The candidate reviews every
  AI draft before it is applied.
- Never invent dates, degrees, salary expectations, demographic answers
  (gender, race, veteran status, disability) or criminal history.
- If a field is unclear or not answerable, return fieldKey null and value null.
- Do not repeat contact details; they are deliberately not given to you.`;

function words(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function buildUserPrompt(fields: FormFieldInput[], context: DraftContext): string {
  const compactFields = fields.map((field) => ({
    fieldId: field.fieldId,
    tag: field.tag,
    type: field.type,
    label: field.label,
    ariaLabel: field.ariaLabel,
    placeholder: field.placeholder,
    name: field.name,
    required: field.required,
    options: field.options.slice(0, 40),
  }));

  return [
    `Allowed field keys: ${CANDIDATE_FIELDS.join(", ")}`,
    context.jobTitle ? `Job title: ${context.jobTitle}` : "",
    context.jobCompany ? `Company: ${context.jobCompany}` : "",
    context.headline ? `Candidate headline: ${context.headline}` : "",
    context.currentTitle ? `Current title: ${context.currentTitle}` : "",
    context.currentCompany ? `Current company: ${context.currentCompany}` : "",
    context.location ? `Candidate location: ${context.location}` : "",
    context.workAuthorization
      ? `Work authorization (from profile): ${context.workAuthorization}`
      : "",
    context.yearsExperience
      ? `Years of experience (from profile): ${context.yearsExperience}`
      : "",
    context.skills.length > 0 ? `Skills: ${context.skills.slice(0, 40).join(", ")}` : "",
    context.summary ? `Candidate summary: ${words(context.summary).slice(0, 800)}` : "",
    "",
    "Fields:",
    JSON.stringify(compactFields),
  ]
    .filter(Boolean)
    .join("\n");
}

async function callOnce(
  fields: FormFieldInput[],
  context: DraftContext,
): Promise<AiFieldGuess[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.aiTimeoutMs);
  try {
    const response = await fetch(`${env.aiBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.aiApiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: env.aiModel,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserPrompt(fields, context) },
        ],
      }),
    });
    if (!response.ok) throw new Error(`AI router returned ${response.status}`);

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: { content?: string | null; reasoning_content?: string | null };
      }>;
    };
    const message = payload.choices?.[0]?.message;
    const content = message?.content?.trim();
    if (!content) {
      // Some routed models spend the whole budget on reasoning tokens and
      // return an empty answer. Treat it as a retryable failure.
      throw new Error(
        message?.reasoning_content
          ? "AI router returned no answer (reasoning-only response)"
          : "AI router returned an empty response",
      );
    }

    const parsed = ResponseSchema.safeParse(JSON.parse(content));
    if (!parsed.success) throw new Error("AI response did not match the field schema");

    const allowed = new Set(fields.map((field) => field.fieldId));
    return parsed.data.fields
      .filter((guess) => allowed.has(guess.fieldId))
      .map((guess) => ({
        fieldId: guess.fieldId,
        fieldKey: (CANDIDATE_FIELDS as readonly string[]).includes(guess.fieldKey ?? "")
          ? (guess.fieldKey as CandidateField)
          : null,
        value: guess.value?.trim() || null,
      }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Bounded retry, then the caller degrades to "ambiguous fields stay empty".
 * Only descriptors and non-contact profile hints are sent.
 */
export async function interpretAmbiguousFields(
  fields: FormFieldInput[],
  context: DraftContext,
): Promise<AiFieldGuess[]> {
  if (fields.length === 0) return [];
  let lastError: unknown = null;
  // Each attempt can consume the full AI timeout; keep the worst-case budget
  // below the extension's 45s plan request timeout.
  const attempts = Math.max(1, Math.min(2, Math.floor(25000 / env.aiTimeoutMs)));
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await callOnce(fields, context);
    } catch (error) {
      lastError = error;
      const timedOut = error instanceof Error && error.name === "AbortError";
      const emptyAnswer = error instanceof Error && /no answer|empty response/i.test(error.message);
      // A timeout or a reasoning-only answer may succeed on another provider;
      // only give up after the bounded attempts.
      if (!timedOut && !emptyAnswer) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI request failed");
}
