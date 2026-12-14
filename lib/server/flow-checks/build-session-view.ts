import "server-only";

import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import { isFormattingExportReady } from "@/lib/flow-checks/formatting-stage";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import type { FlowAnalysis, FlowChecksProgress, LocatedSentence } from "@/lib/flow-checks/types";
import { loadPaperPortal } from "@/lib/papers/load";
import { readFlowFormatting } from "@/lib/server/flow-checks/store";

export async function buildFlowChecksSessionView(input: {
  userId: string;
  paperId: string;
  analysis: FlowAnalysis;
  progress: FlowChecksProgress;
  sentences: LocatedSentence[];
  mode: "work" | "review";
  /** Spoken names of Skeleton sections with none of the student's writing. */
  emptySections?: string[];
}) {
  let formattingContext: ReturnType<typeof flowFormattingContext> | undefined;
  if (input.progress.finalPassDone || input.progress.formattingConfirmed) {
    const portal = await loadPaperPortal(input.userId, input.paperId);
    if (portal) {
      const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
      const portalStyle =
        portal.requirements?.citationStyle.value && portal.requirements.citationStyle.value !== "other"
          ? portal.requirements.citationStyle.value
          : portal.requirements?.citationStyleOther || portal.paper.citation_style;
      formattingContext = flowFormattingContext({
        progress: input.progress,
        requirements: portal.requirements,
        assignmentText,
        formattingRules: portal.requirements?.formattingRules.value ?? null,
        portalCitationStyle: portalStyle,
      });
    }
  }
  const formatting = isFormattingExportReady(input.progress)
    ? await readFlowFormatting(input.paperId, input.userId)
    : null;
  return buildFlowSessionView({
    emptySections: input.emptySections,
    analysis: input.analysis,
    progress: input.progress,
    sentences: input.sentences,
    mode: input.mode,
    paperId: input.paperId,
    formatting,
    formattingContext,
  });
}