// SOP: coaching only, never generate submission text

import { clientSafeFlowChecksPayload } from "@/lib/flow-checks/client-payload";
import {
  flowClosingLine,
  FLOW_EXHAUSTED_MESSAGE,
  FLOW_FORMATTING_QUESTION,
  allFlagsResolved,
  clientFlagView,
  flowFlagsForSession,
  flowPhase,
  nextUnresolvedFlag,
  reviewItems,
} from "@/lib/flow-checks/progress";
import { formattingSourceDropdownTitles, type BibliographyEntry, type FlowFormattingResult } from "@/lib/flow-checks/formatting";
import {
  plainExportEndpoint as FLOW_EXPORT_PLAIN_URL,
  buildExportOptionViews as flowExportChoiceViews,
} from "@/lib/flow-checks/flow-formatting-context";
import { isFormattingExportReady } from "@/lib/flow-checks/formatting-stage";
import type { flowFormattingContext } from "@/lib/flow-checks/flow-formatting-context";
import type { FormattingStageItem } from "@/lib/flow-checks/formatting-stage";
import type { FlowAnalysis, FlowChecksProgress, FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";

export type ClientFormattingSummary = {
  missingDetails: string[];
  insertedCount: number;
  uncertainCitations: NonNullable<FlowFormattingResult["uncertainCitations"]>;
  formatSummary: string[];
  readingTitles: string[];
  mlaHeadingGaps?: { name: boolean; instructor: boolean; date: boolean };
  headingDetails?: { studentName: string; instructorName: string; due: string; course: string };
};

export function clientFormattingSummary(result: FlowFormattingResult): ClientFormattingSummary {
  const readingTitles = result.readingTitles?.length
    ? result.readingTitles
    : formattingSourceDropdownTitles(result.savedReadings ?? []);
  const mla = (result.paper.citationStyle ?? "").toUpperCase().includes("MLA");
  const savedHeading = result.studentFormattingChoices?.headingDetails;
  const studentName = savedHeading?.studentName?.trim() || result.paper.studentName?.trim() || "";
  const instructorName = savedHeading?.instructorName?.trim() || result.paper.instructorName?.trim() || "";
  const due = savedHeading?.due?.trim() || result.paper.due?.trim() || "";
  return {
    missingDetails: result.missingDetails,
    insertedCount: result.insertedCitations.length,
    uncertainCitations: result.uncertainCitations ?? [],
    formatSummary: result.formatSummary ?? [],
    readingTitles,
    mlaHeadingGaps: mla
      ? {
          name: !studentName,
          instructor: !instructorName,
          date: !due,
        }
      : undefined,
    headingDetails: {
      studentName,
      instructorName,
      due,
      course: result.paper.course ?? "",
    },
  };
}

export function buildFlowSessionView(input: {
  analysis: FlowAnalysis;
  progress: FlowChecksProgress;
  sentences: LocatedSentence[];
  mode: "work" | "review";
  formatting?: FlowFormattingResult | null;
  paperId?: string;
  formattingContext?: ReturnType<typeof flowFormattingContext>;
  /** Skeleton sections with none of the student's writing; the paper is never called clean while any exist. */
  emptySections?: string[];
}) {
  const flags = flowFlagsForSession(input.analysis.flags, input.sentences);
  const ctx = input.formattingContext;
  const phase = flowPhase(flags, input.progress, input.mode, {
    assignmentStyle: ctx?.assignmentStyle,
    needsOptIn: ctx?.needsOptIn,
    hasFormattingStyle: ctx?.hasFormattingStyle,
  });
  const resolvedCount = flags.filter((flag) => Boolean(input.progress.resolved[flag.id])).length;
  const base: Record<string, unknown> = {
    ok: true,
    phase,
    flagCount: flags.length,
    resolvedCount,
  };

  if (phase === "flag") {
    const flag = nextUnresolvedFlag(flags, input.progress);
    if (flag) base.flag = clientFlagView(flag, input.sentences);
  }
  if (phase === "exhausted") {
    base.message = FLOW_EXHAUSTED_MESSAGE;
    base.review = reviewItems(flags, input.progress, input.sentences);
  }
  if (phase === "flow_clean") {
    base.message = flowClosingLine(flags, input.progress);
    base.review = reviewItems(flags, input.progress, input.sentences);
  }
  if (phase === "formatting_style_pick") {
    base.message = "Which citation style should Pau use for this paper?";
    base.review = reviewItems(flags, input.progress, input.sentences);
    if (ctx?.style) base.formattingStyle = ctx.style;
  }
  if (phase === "formatting_opt_in") {
    base.message = "Your assignment doesn't require everything. Choose what Pau should add.";
    base.pendingFormattingItems = (["titlePage", "inTextCitations", "bibliography"] as FormattingStageItem[]).filter(
      (key) => ctx?.plan[key]?.needsPrompt,
    );
    base.review = reviewItems(flags, input.progress, input.sentences);
  }
  if (phase === "formatting_prompt") {
    base.message = FLOW_FORMATTING_QUESTION;
    base.flowCleanNote = flowClosingLine(flags, input.progress);
    base.review = reviewItems(flags, input.progress, input.sentences);
    if (ctx?.style) base.formattingStyle = ctx.style;
  }
  if (phase === "export_step") {
    base.message = "Your paper is ready to export.";
    base.review = reviewItems(flags, input.progress, input.sentences);
    if (input.formatting) {
      base.formatting = clientFormattingSummary(input.formatting);
    }
    if (input.paperId) {
      base.exportChoices = flowExportChoiceViews({
        paperId: input.paperId,
        preferred: ctx?.preferredExport ?? null,
      });
      base.exportCopyHref = FLOW_EXPORT_PLAIN_URL(input.paperId);
    }
  }
  if (phase === "formatting_result") {
    base.message = "Formatted paper is ready to download.";
    base.review = reviewItems(flags, input.progress, input.sentences);
    if (input.formatting) {
      base.formatting = clientFormattingSummary(input.formatting);
    }
  }
  if (phase === "final_pass") {
    base.message = flowClosingLine(flags, input.progress);
  }
  if (phase === "review") {
    base.review = reviewItems(flags, input.progress, input.sentences);
    base.readOnly = true;
  }

  const empty = input.emptySections ?? [];
  const CLEAN_PHASES = ["flow_clean", "final_pass", "formatting_style_pick", "formatting_opt_in", "formatting_prompt", "formatting_result", "export_step"];
  if (empty.length > 0 && CLEAN_PHASES.includes(phase)) {
    const plain = empty.filter((e) => !e.includes(" has an idea, no sentences yet"));
    const ideas = empty.filter((e) => e.includes(" has an idea, no sentences yet")).map((e) => e.replace(" has an idea, no sentences yet", ""));
    const join = (xs: string[]) => (xs.length === 1 ? `the ${xs[0]}` : `the ${xs.slice(0, -1).join(", the ")} and the ${xs[xs.length - 1]}`);
    const parts: string[] = [];
    if (plain.length) parts.push(`${join(plain)} ${plain.length === 1 ? "has" : "have"} none of your writing yet`);
    if (ideas.length) parts.push(`${join(ideas)} ${ideas.length === 1 ? "has" : "have"} an idea, no sentences yet`);
    const sentence = parts.join(", and ");
    const names = sentence;
    const verb = "";
    const cap = `${sentence[0]!.toUpperCase()}${sentence.slice(1)}`;
    const emptyView: Record<string, unknown> = {
      ok: true,
      phase: "flow_clean",
      flagCount: flags.length,
      resolvedCount,
      emptySections: empty,
      message: `${cap}, so I can only check what's there. Want to go back and add it?`,
      review: reviewItems(flags, input.progress, input.sentences),
    };
    return clientSafeFlowChecksPayload(emptyView);
  }

  return clientSafeFlowChecksPayload(base);
}

/** Final pass and review never surface new flags. */
export function finalPassDoesNotReflag(flags: FlowFlag[], progress: FlowChecksProgress): boolean {
  return allFlagsResolved(flags, progress);
}