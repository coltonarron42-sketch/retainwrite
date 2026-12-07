// SOP: coaching only, never generate submission text

import { clientSafeFlowChecksPayload } from "@/lib/flow-checks/client-payload";
import {
  FLOW_EXHAUSTED_MESSAGE,
  FLOW_FINAL_PASS_LINE,
  allFlagsResolved,
  clientFlagView,
  flowPhase,
  nextUnresolvedFlag,
  reviewItems,
} from "@/lib/flow-checks/progress";
import type { FlowAnalysis, FlowChecksProgress, FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";

export function buildFlowSessionView(input: {
  analysis: FlowAnalysis;
  progress: FlowChecksProgress;
  sentences: LocatedSentence[];
  mode: "work" | "review";
}) {
  const { flags } = input.analysis;
  const phase = flowPhase(flags, input.progress, input.mode);
  const base: Record<string, unknown> = {
    ok: true,
    phase,
    flagCount: flags.length,
    resolvedCount: Object.keys(input.progress.resolved).length,
  };

  if (phase === "flag") {
    const flag = nextUnresolvedFlag(flags, input.progress);
    if (flag) base.flag = clientFlagView(flag, input.sentences);
  }
  if (phase === "exhausted") {
    base.message = FLOW_EXHAUSTED_MESSAGE;
    base.review = reviewItems(flags, input.progress, input.sentences);
  }
  if (phase === "final_pass") {
    base.message = FLOW_FINAL_PASS_LINE;
  }
  if (phase === "review") {
    base.review = reviewItems(flags, input.progress, input.sentences);
    base.readOnly = true;
  }

  return clientSafeFlowChecksPayload(base);
}

/** Final pass and review never surface new flags. */
export function finalPassDoesNotReflag(flags: FlowFlag[], progress: FlowChecksProgress): boolean {
  return allFlagsResolved(flags, progress);
}