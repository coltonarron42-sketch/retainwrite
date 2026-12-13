import type { AssignmentRequirements } from "@/lib/assignment/schema";
import {
  assignmentCitationStyle,
  formattingApplyFlags,
  formattingItemPlan,
  isLegacyFormattingComplete,
  needsFormattingOptInPrompts,
  resolvedFormattingStyle,
  studentSavedSourceCount,
} from "@/lib/flow-checks/formatting-stage";
import type { FlowChecksProgress } from "@/lib/flow-checks/types";

export type FlowExportChoice = "docx" | "pdf" | "copy";

const EXPORT_LABELS: Record<FlowExportChoice, string> = {
  docx: "Download Word (.docx)",
  pdf: "Download PDF",
  copy: "Copy text",
};

export function assignmentPreferredExportChoice(
  assignmentText: string,
  formattingRules: string[] | null,
): FlowExportChoice | null {
  const blob = `${(formattingRules ?? []).join(" ")} ${assignmentText}`.toLowerCase();
  if (/\b(portable document|submit(?:ted)?\s+as\s+)?pdf\b|\b\.pdf\b/.test(blob) && !/\b(no|not|without)\s+pdf\b/.test(blob)) {
    return "pdf";
  }
  if (
    /\b(word document|microsoft word|submit(?:ted)?\s+as\s+word)\b|\b\.docx?\b/.test(blob) &&
    !/\b(no|not|without)\s+(word|docx)\b/.test(blob)
  ) {
    return "docx";
  }
  return null;
}

export function orderedExportChoices(preferred: FlowExportChoice | null): FlowExportChoice[] {
  const rest = (items: FlowExportChoice[], head: FlowExportChoice) => [head, ...items.filter((id) => id !== head)];
  if (preferred === "pdf") return rest(["docx", "pdf", "copy"], "pdf");
  if (preferred === "docx") return rest(["docx", "pdf", "copy"], "docx");
  return ["docx", "pdf", "copy"];
}

export function flowExportChoiceViews(input: {
  paperId: string;
  preferred: FlowExportChoice | null;
}): { id: FlowExportChoice; label: string; preferred: boolean; href: string | null }[] {
  return orderedExportChoices(input.preferred).map((id) => ({
    id,
    label: EXPORT_LABELS[id],
    preferred: input.preferred === id,
    href:
      id === "copy"
        ? null
        : `/api/papers/${input.paperId}/export?format=${id === "docx" ? "docx" : "pdf"}&flowFormatted=1`,
  }));
}

export const FLOW_EXPORT_PLAIN_URL = (paperId: string) =>
  `/api/papers/${paperId}/export?format=plain&flowFormatted=1`;

export function flowFormattingContext(input: {
  progress: FlowChecksProgress;
  requirements: AssignmentRequirements | null;
  assignmentText: string;
  formattingRules: string[] | null;
  portalCitationStyle?: string | null;
}) {
  const assignmentStyle = assignmentCitationStyle(input.requirements, input.assignmentText);
  const style = resolvedFormattingStyle(input.progress, assignmentStyle, input.portalCitationStyle);
  const plan = formattingItemPlan({
    assignmentText: input.assignmentText,
    formattingRules: input.formattingRules,
    citationStyle: style,
    savedSourceCount: studentSavedSourceCount(input.requirements),
    optIns: input.progress.formattingStage?.optIns,
  });
  return {
    assignmentStyle,
    style,
    plan,
    apply: formattingApplyFlags(plan),
    needsOptIn: input.progress.finalPassDone ? needsFormattingOptInPrompts(plan) : false,
    hasFormattingStyle: Boolean(
      assignmentStyle ||
        input.progress.formattingStage?.style ||
        isLegacyFormattingComplete(input.progress),
    ),
    preferredExport: assignmentPreferredExportChoice(input.assignmentText, input.formattingRules),
    assignmentText: input.assignmentText,
    formattingRules: input.formattingRules,
  };
}