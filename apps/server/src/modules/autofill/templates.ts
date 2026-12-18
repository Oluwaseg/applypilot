import type { AnswerTemplate } from "@prisma/client";
import type { AnswerTemplateDto } from "@applypilot/shared-types";
import type { AnswerTemplateCreateInput } from "@applypilot/validators";
import { prisma } from "../../db/prisma.js";
import { containsPhrase, jaccard, normalizeText, tokenize } from "../../lib/text.js";

function parseTags(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    return [];
  }
}

export function toAnswerTemplateDto(template: AnswerTemplate): AnswerTemplateDto {
  return {
    id: template.id,
    questionPattern: template.questionPattern,
    answer: template.answer,
    tags: parseTags(template.tags),
    approved: template.approved,
    lastUsedAt: template.lastUsedAt?.toISOString() ?? null,
    createdAt: template.createdAt.toISOString(),
    updatedAt: template.updatedAt.toISOString(),
  };
}

export async function listAnswerTemplates(workspaceId: string): Promise<AnswerTemplateDto[]> {
  const templates = await prisma.answerTemplate.findMany({
    where: { workspaceId },
    orderBy: [{ approved: "desc" }, { updatedAt: "desc" }],
  });
  return templates.map(toAnswerTemplateDto);
}

export async function createAnswerTemplate(
  workspaceId: string,
  input: AnswerTemplateCreateInput,
): Promise<AnswerTemplateDto> {
  const template = await prisma.answerTemplate.create({
    data: {
      workspaceId,
      questionPattern: input.questionPattern,
      answer: input.answer,
      tags: JSON.stringify(input.tags),
      approved: input.approved,
    },
  });
  return toAnswerTemplateDto(template);
}

export async function deleteAnswerTemplate(
  workspaceId: string,
  id: string,
): Promise<void> {
  await prisma.answerTemplate.deleteMany({ where: { id, workspaceId } });
}

export interface TemplateMatch {
  template: AnswerTemplate;
  score: number;
}

/** Approved templates only. Exact normalised question beats containment, then overlap. */
export async function findAnswerTemplate(
  workspaceId: string,
  question: string,
): Promise<TemplateMatch | null> {
  const wanted = normalizeText(question);
  if (!wanted) return null;

  const templates = await prisma.answerTemplate.findMany({
    where: { workspaceId, approved: true },
  });

  let best: TemplateMatch | null = null;
  for (const template of templates) {
    const pattern = normalizeText(template.questionPattern);
    if (!pattern) continue;

    let score = 0;
    if (pattern === wanted) score = 3;
    else if (pattern.length >= 6 && containsPhrase(wanted, pattern)) score = 2;
    else if (
      pattern.length >= 6 &&
      tokenize(pattern).length >= 2 &&
      jaccard(tokenize(wanted), tokenize(pattern)) >= 0.7
    ) {
      score = 1;
    }

    if (score > 0 && (!best || score > best.score)) best = { template, score };
  }
  return best;
}
