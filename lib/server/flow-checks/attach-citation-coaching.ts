import "server-only";

import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { orderFlowFlags } from "@/lib/flow-checks/progress";
import type { FlowAnalysis, LocatedSentence } from "@/lib/flow-checks/types";
import { sourceTextCacheKey, sourceTextMap, type SourceTextCache } from "@/lib/flow-checks/source-text";
import { loadPaperPortal } from "@/lib/papers/load";
import { readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";

function readSourceTextCache(saves: { field_key?: string | null; draft_text?: string | null }[], paperId: string): SourceTextCache | null {
  const key = sourceTextCacheKey(paperId);
  const row = saves.find((r) => r.field_key === key);
  if (!row?.draft_text) return null;
  try {
    return JSON.parse(row.draft_text) as SourceTextCache;
  } catch {
    return null;
  }
}

export async function attachCitationCoachingToAnalysis(input: {
  analysis: FlowAnalysis;
  sentences: LocatedSentence[];
  drafts: Record<string, string>;
  paperId: string;
  userId: string;
  saves: { field_key?: string | null; draft_text?: string | null }[];
}): Promise<FlowAnalysis> {
  const portal = await loadPaperPortal(input.userId, input.paperId);
  if (!portal) return input.analysis;
  const readings = readingsFromRequirements(portal.requirements);
  const sourceTexts = sourceTextMap(readSourceTextCache(input.saves, input.paperId));
  const paperText = Object.values(input.drafts).join("\n\n");
  const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
  const citationFlags = buildCitationCoachingFlags({
    sentences: input.sentences,
    paperText,
    readings,
    sourceTexts,
    citationStyle: portal.requirements?.citationStyle?.value ?? null,
    requirements: portal.requirements ?? null,
    assignmentText,
  });
  const keep = input.analysis.flags.filter((f) => f.type !== "citation_count" && f.type !== "citation_claim");
  const flags = orderFlowFlags([...keep, ...citationFlags], input.sentences);
  return { ...input.analysis, flags };
}