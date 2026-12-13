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

export type FlowExportChoice =
  | "docx"
  | "pdf"
  | "copy";

const EXPORT_BUTTON_TEXT: Record<FlowExportChoice, string> = {
  docx: `Download Word (.docx)`,
  pdf: "Download PDF",
  copy: "Copy text",
};

export function preferredExportFormat(
  assignmentText: string,
  rules: string[] | null,
): FlowExportChoice | null {
  const joined = [assignmentText, ...(rules ?? [])].join(" ").toLowerCase();
  const wantsPdf = /\b(?:portable document|submit(?:ted)?\s+as\s+)?pdf\b|\b\.pdf\b/.test(joined);
  const avoidsPdf = /\b(?:no|not|without)\s+pdf\b/.test(joined);
  if (wantsPdf && !avoidsPdf) return "pdf";
  const wantsDocx = /\b(?:word document|microsoft word|submit(?:ted)?\s+as\s+word)\b|\b\.docx?\b/.test(joined);
  const avoidsDocx = /\b(?:no|not|without)\s+(?:word|docx)\b/.test(joined);
  if (wantsDocx && !avoidsDocx) return "docx";
  return null;
}

export function sortExportFormats(preferred: FlowExportChoice | null): FlowExportChoice[] {
  const base: FlowExportChoice[] = ["docx", "pdf", "copy"];
  if (!preferred || preferred === "docx") return base;
  return [preferred, ...base.filter((item) => item !== preferred)];
}

export type ExportOptionView = {
  id: FlowExportChoice;
  label: string;
  preferred: boolean;
  href: string | null;
};

export function buildExportOptionViews(input: {
  paperId: string;
  preferred: null | FlowExportChoice;
}): ExportOptionView[] {
  return sortExportFormats(input.preferred).map((choice) => ({
    id: choice,
    label: EXPORT_BUTTON_TEXT[choice],
    preferred: input.preferred === choice,
    href:
      choice === "copy"
        ? null
        : `/api/papers/${input.paperId}/export?format=${choice}&flowFormatted=1`,
  }));
}

export function plainExportEndpoint(paperId: string): string {
  return `/api/papers/${paperId}/export?format=plain&flowFormatted=1`;
}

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
    preferredExport: preferredExportFormat(input.assignmentText, input.formattingRules),
    assignmentText: input.assignmentText,
    formattingRules: input.formattingRules,
  };
}