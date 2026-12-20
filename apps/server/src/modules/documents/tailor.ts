import type { Job } from "@prisma/client";
import type { ResumeProfile } from "@applypilot/validators";
import { z } from "zod";
import { env } from "../../config/env.js";
import { redactPersonalData } from "../../lib/redact.js";

const MAX_DESCRIPTION_CHARS = 8000;

const SYSTEM_PROMPT = `You tailor a resume to a specific job description. You must keep every fact true.

Return ONLY a JSON object with this shape:
{
  "summary": string,
  "experience": [{ "index": number, "bullets": string[] }],
  "skillsPriority": string[]
}

Rules:
- summary: 2-4 sentences, focused on the target role and the candidate's real strengths.
- experience: rewrite the bullets for the listed experience indexes so they highlight work relevant to the job. Keep the same employers and dates; do not invent projects, metrics, tools, or responsibilities.
- skillsPriority: a list of skill names that already appear in the resume, ordered so the most job-relevant ones come first.
- Use only facts present in the resume. Do not add new skills, tools, certifications, degrees, or employers.
- Keep bullet counts close to the original. Each bullet under 30 words.
- Return valid JSON only.`;

interface AiResult {
  summary: string;
  experience: Array<{ index: number; bullets: string[] }>;
  skillsPriority: string[];
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
}

function stripCodeFence(content: string): string {
  const trimmed = content.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  return trimmed.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```$/, "").trim();
}

function extractJson(content: string): unknown {
  const stripped = stripCodeFence(content);
  try {
    return JSON.parse(stripped);
  } catch {
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(stripped.slice(start, end + 1));
    }
    throw new Error("AI response was not valid JSON");
  }
}

async function callOnce(profile: ResumeProfile, job: Job): Promise<AiResult> {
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
        temperature: 0.3,
        max_tokens: 4000,
        reasoning_effort: "low",
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              `Job title: ${job.title}`,
              `Company: ${job.company}`,
              job.location ? `Location: ${job.location}` : null,
              "",
              "Job description:",
              redactPersonalData(job.descriptionText).slice(0, MAX_DESCRIPTION_CHARS),
              "",
              "Resume summary:",
              redactPersonalData(profile.summary),
              "",
              "Skills:",
              profile.skills.map((group) => `${group.category}: ${group.items.join(", ")}`).join("\n"),
              "",
              "Experience:",
              profile.experience
                .map((entry, index) => `[${index}] ${entry.title} at ${entry.company}\n${entry.bullets.map((bullet) => `- ${redactPersonalData(bullet)}`).join("\n")}`)
                .join("\n\n"),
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
      parsedJson = extractJson(content);
    } catch {
      throw new Error("AI response was not valid JSON");
    }

    const schema = z.object({
      summary: z.string().trim().min(1).max(1200),
      experience: z.array(
        z.object({
          index: z.number().int().nonnegative(),
          bullets: z.array(z.string().trim().min(1)).max(8),
        }),
      ),
      skillsPriority: z.array(z.string()).max(50).default([]),
    });

    const parsed = schema.safeParse(parsedJson);
    if (!parsed.success) {
      throw new Error("AI response did not match the tailoring schema");
    }

    return {
      summary: parsed.data.summary,
      experience: parsed.data.experience,
      skillsPriority: parsed.data.skillsPriority,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function tailorProfileWithAi(
  profile: ResumeProfile,
  job: Job,
): Promise<AiResult> {
  let lastError: unknown = null;
  const attempts = env.aiTimeoutMs <= 22000 ? 2 : 1;
  const startedAt = Date.now();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (attempt > 0 && Date.now() - startedAt > 34000) break;
    try {
      return await callOnce(profile, job);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : "";
      if (/AI router returned 4\d\d/.test(message)) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI request failed");
}
