import type { Job } from "@prisma/client";
import { JobRequirementsSchema, type JobRequirementsInput } from "@applypilot/validators";
import { env } from "../../config/env.js";
import { redactPersonalData } from "../../lib/redact.js";

const MAX_DESCRIPTION_CHARS = 8000;

const SYSTEM_PROMPT = `You extract hiring requirements from a job posting for a resume matcher.
Return ONLY a JSON object matching this TypeScript shape:

{
  "title": string,
  "company": string,
  "seniority": string | null,      // "Junior", "Mid-level", "Senior", "Staff", "Principal", "Lead" or null
  "minYears": number | null,       // minimum years of experience, if stated
  "domain": string,                // short domain label, e.g. "Cloud", "Networking", "Machine learning"
  "mustHave": Requirement[],
  "niceToHave": Requirement[],
  "responsibilities": string[],    // at most 8 short bullets
  "keywords": string[]             // at most 30 short labels
}

type Requirement = { "label": string, "category": string, "aliases": string[] }

Rules:
- Use short canonical labels ("Kubernetes", not "Experience with Kubernetes is required").
- category is a short group such as "cloud", "containers", "networking", "security", "databases", "scripting", "practices".
- aliases contain alternate names only (e.g. "k8s"), never full sentences.
- Split explicit requirements from preferred/nice-to-have wording.
- Do not invent requirements that are not supported by the posting.
- Use an empty array when a section is absent.`;

interface AiResult {
  requirements: JobRequirementsInput;
  model: string;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
}

function stripCodeFence(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed
    .replace(/^```[a-zA-Z]*\s*/, "")
    .replace(/\s*```$/, "")
    .trim();
}

/**
 * Calls the Free-LLM Router (OpenAI-compatible). The caller decides whether a
 * failure is fatal or falls back to rules; this function never logs the
 * description or the model output.
 */
export async function extractRequirementsWithAi(job: Job): Promise<AiResult> {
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
          {
            role: "user",
            content: [
              `Job title: ${job.title}`,
              `Company: ${job.company}`,
              job.location ? `Location: ${job.location}` : null,
              "",
              "Posting:",
              redactPersonalData(job.descriptionText).slice(0, MAX_DESCRIPTION_CHARS),
            ]
              .filter((line) => line !== null)
              .join("\n"),
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`AI router returned ${response.status}`);
    }

    const payload = (await response.json()) as ChatCompletionResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("AI router returned an empty response");

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripCodeFence(content));
    } catch {
      throw new Error("AI response was not valid JSON");
    }

    const parsed = JobRequirementsSchema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new Error("AI response did not match the requirements schema");
    }

    return {
      model: env.aiModel,
      requirements: {
        ...parsed.data,
        title: parsed.data.title || job.title,
        company: parsed.data.company || job.company,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
