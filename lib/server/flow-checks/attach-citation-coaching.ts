import "server-only";

import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { dedupeFlowFlags, orderFlowFlags } from "@/lib/flow-checks/progress";
import type { FlowAnalysis, LocatedSentence } from "@/lib/flow-checks/types";
import { loadPaperPortal } from "@/lib/papers/load";
import { intakeSourceChecksByUrl } from "@/lib/intake/reading-source-check-sync";
import { readIntakeSourceCheckCacheFromSaves } from "@/lib/intake/source-check-types";
import { readingsFromRequirements } from "@/lib/server/flow-checks/run-formatting";
import { persistSourceTextCache } from "@/lib/server/flow-checks/persist-source-text-cache";
import { resolveSourceTextsForCoaching } from "@/lib/server/flow-checks/resolve-source-texts";
import { createClient } from "@/lib/supabase/server";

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
  const { sourceTexts, cacheGrew, cache } = await resolveSourceTextsForCoaching({
    paperId: input.paperId,
    readings,
    saves: input.saves,
  });
  if (cacheGrew) {
    const supabase = await createClient();
    void persistSourceTextCache(supabase, { paperId: input.paperId, userId: input.userId, cache });
  }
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
    intakeChecksByUrl: intakeSourceChecksByUrl(readIntakeSourceCheckCacheFromSaves(input.saves, input.paperId)),
  });
  const keep = input.analysis.flags.filter((f) => f.type !== "citation_count" && f.type !== "citation_claim");
  const seenCitationFlagIds = new Set<string>();
  const dedupedCitationFlags = citationFlags.filter((flag) => {
    if (seenCitationFlagIds.has(flag.id)) return false;
    seenCitationFlagIds.add(flag.id);
    return true;
  });
  const flags = orderFlowFlags(dedupeFlowFlags([...keep, ...dedupedCitationFlags], input.sentences), input.sentences);
  return { ...input.analysis, flags };
}