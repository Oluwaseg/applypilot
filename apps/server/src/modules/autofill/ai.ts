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
  skills: string[];
}

const SYSTEM_PROMPT = `You help label job application form fields for one candidate.
Return ONLY JSON: {"fields":[{"fieldId":"...","fieldKey":"...","value":null}]}

- fieldKey must be one of the allowed candidate keys, or null.
- Use fieldKey for identity/contact fields where the value is already known.
- Use value only for open questions (e.g. "Why do you want this role?") and only
  facts present in the candidate context.
- Never invent dates, degrees, certifications, work authorization or salary.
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
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("AI router returned an empty response");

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
 * One bounded retry, then the caller degrades to "ambiguous fields stay empty".
 * Only descriptors and non-contact profile hints are sent.
 */
export async function interpretAmbiguousFields(
  fields: FormFieldInput[],
  context: DraftContext,
): Promise<AiFieldGuess[]> {
  if (fields.length === 0) return [];
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await callOnce(fields, context);
    } catch (error) {
      lastError = error;
      if (error instanceof Error && error.name === "AbortError") break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI request failed");
}
