import "server-only";

import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { orderFlowFlags } from "@/lib/flow-checks/progress";
import type { FlowAnalysis, LocatedSentence } from "@/lib/flow-checks/types";
import { loadPaperPortal } from "@/lib/papers/load";
import { readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";
import { resolveSourceTextsForCoaching } from "@/lib/server/flow-checks/resolve-source-texts";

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
  const sourceTexts = await resolveSourceTextsForCoaching({
    paperId: input.paperId,
    readings,
    saves: input.saves,
  });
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