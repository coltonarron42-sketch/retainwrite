import "server-only";

import { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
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
}) {
  let formattingContext: ReturnType<typeof flowFormattingContext> | undefined;
  if (input.progress.finalPassDone || input.progress.formattingConfirmed) {
    const portal = await loadPaperPortal(input.userId, input.paperId);
    if (portal) {
      const assignmentText = [portal.rawText, portal.paper.assignment_prompt ?? ""].filter(Boolean).join("\n");
      formattingContext = flowFormattingContext({
        progress: input.progress,
        requirements: portal.requirements,
        assignmentText,
        formattingRules: portal.requirements?.formattingRules.value ?? null,
      });
    }
  }
  const formatting =
    input.progress.formattingStage?.complete || input.progress.formattingConfirmed
      ? await readFlowFormatting(input.paperId, input.userId)
      : null;
  return buildFlowSessionView({
    analysis: input.analysis,
    progress: input.progress,
    sentences: input.sentences,
    mode: input.mode,
    paperId: input.paperId,
    formatting,
    formattingContext,
  });
}