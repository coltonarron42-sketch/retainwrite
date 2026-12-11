// SOP: coaching only, never generate submission text

import { needsTitlePage } from "@/lib/skeleton/sections";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { FlowFormattingResult } from "@/lib/flow-checks/formatting";
import type { FlowChecksProgress } from "@/lib/flow-checks/types";

export type FormattingStyleChoice = "apa" | "mla" | "chicago" | "none";

export type FormattingStageItem = "titlePage" | "inTextCitations" | "bibliography";

export type FormattingStageState = {
  style?: string;
  styleFromAssignment?: boolean;
  optIns?: Partial<Record<FormattingStageItem, boolean>>;
  complete?: boolean;
};

export const FORMATTING_STYLE_LABELS: Record<Exclude<FormattingStyleChoice, "none">, string> = {
  apa: "APA 7",
  mla: "MLA 9",
  chicago: "Chicago 17 Notes",
};

const ASSIGNMENT_STYLE_RULES: { pattern: RegExp; style: string }[] = [
  { pattern: /\bmla\s*9\b|\bmodern language association\b.*\b9\b/i, style: "MLA 9" },
  { pattern: /\bmla\b/i, style: "MLA 9" },
  { pattern: /\bapa\s*7\b|\bamerican psychological association\b.*\b7\b/i, style: "APA 7" },
  { pattern: /\bapa\b/i, style: "APA 7" },
  {
    pattern: /\bchicago\b.*\bnotes?\s*[- ]?bibliography\b|\bchicago\s*17\s*notes\b|\bturabian\b/i,
    style: "Chicago 17 Notes",
  },
  { pattern: /\bchicago\b/i, style: "Chicago 17 Notes" },
];

/** Rubric / assignment names a style — skip the student picker. */
export function assignmentCitationStyle(
  requirements: AssignmentRequirements | null,
  assignmentText: string,
): string | null {
  const raw = requirements?.citationStyle?.value;
  if (raw && raw !== "other") {
    const up = raw.toUpperCase();
    if (up.includes("MLA")) return "MLA 9";
    if (up.includes("CHICAGO")) return "Chicago 17 Notes";
    if (up.includes("APA")) return "APA 7";
    return raw;
  }
  const other = (requirements?.citationStyleOther ?? "").trim();
  if (other) {
    const up = other.toUpperCase();
    if (up.includes("MLA")) return "MLA 9";
    if (up.includes("CHICAGO")) return "Chicago 17 Notes";
    if (up.includes("APA")) return "APA 7";
    return other;
  }
  const blob = assignmentText ?? "";
  for (const rule of ASSIGNMENT_STYLE_RULES) {
    if (rule.pattern.test(blob)) return rule.style;
  }
  return null;
}

export function styleChoiceToCitationStyle(choice: FormattingStyleChoice): string {
  if (choice === "none" || choice === "apa") return "APA 7";
  if (choice === "mla") return "MLA 9";
  return "Chicago 17 Notes";
}

export function resolvedFormattingStyle(
  progress: FlowChecksProgress,
  assignmentStyle: string | null,
  portalCitationStyle?: string | null,
): string | null {
  if (assignmentStyle) return assignmentStyle;
  if (progress.formattingStage?.style) return progress.formattingStage.style;
  if (isLegacyFormattingComplete(progress) && portalCitationStyle?.trim()) {
    return portalCitationStyle.trim();
  }
  return null;
}

/** Pre-formattingStage papers that already confirmed formatting. */
export function isLegacyFormattingComplete(progress: FlowChecksProgress): boolean {
  return Boolean(progress.formattingConfirmed && progress.formattingStage == null);
}

export function isFormattingExportReady(progress: FlowChecksProgress): boolean {
  if (progress.formattingStage != null) return Boolean(progress.formattingStage.complete);
  return Boolean(progress.formattingConfirmed);
}

export function flowFormattedPortalBuildFlags(
  progress: FlowChecksProgress,
  apply: ReturnType<typeof formattingApplyFlags>,
  style: string | null,
): {
  citationStyleOverride?: string | null;
  applyTitlePage?: boolean;
  applyInTextCitations?: boolean;
  applyBibliography?: boolean;
} {
  if (isLegacyFormattingComplete(progress)) {
    return { citationStyleOverride: style };
  }
  return {
    citationStyleOverride: style,
    applyTitlePage: apply.titlePage,
    applyInTextCitations: apply.inTextCitations,
    applyBibliography: apply.bibliography,
  };
}

export function studentSavedSourceCount(requirements: AssignmentRequirements | null): number {
  const list = [
    ...(requirements?.providedReadings.value ?? []),
    ...(requirements?.providedSources?.value ?? []),
  ];
  return list.filter((row) => {
    const origin = row.origin;
    return origin === "manual" || origin === "pdf_annotation";
  }).length;
}

export type FormattingItemPlan = Record<
  FormattingStageItem,
  { required: boolean; enabled: boolean; needsPrompt: boolean }
>;

export function formattingItemPlan(input: {
  assignmentText: string;
  formattingRules: string[] | null;
  citationStyle: string | null;
  savedSourceCount: number;
  optIns?: Partial<Record<FormattingStageItem, boolean>>;
}): FormattingItemPlan {
  const blob = `${(input.formattingRules ?? []).join(" ")} ${input.assignmentText}`;
  const titleRequired = needsTitlePage({
    formattingRules: input.formattingRules,
    text: input.assignmentText,
  });
  const bibliographyRequired =
    input.savedSourceCount > 0 || /\b(works cited|bibliography|reference list|references page)\b/i.test(blob);
  const inTextRequired =
    input.savedSourceCount > 0 || /\b(in-?text citations?|parenthetical citations?)\b/i.test(blob);

  const plan: FormattingItemPlan = {
    titlePage: { required: titleRequired, enabled: false, needsPrompt: false },
    inTextCitations: { required: inTextRequired, enabled: false, needsPrompt: false },
    bibliography: { required: bibliographyRequired, enabled: false, needsPrompt: false },
  };

  for (const key of Object.keys(plan) as FormattingStageItem[]) {
    const row = plan[key];
    if (row.required) {
      row.enabled = true;
      row.needsPrompt = false;
      continue;
    }
    const opt = input.optIns?.[key];
    if (opt === true) {
      row.enabled = true;
      row.needsPrompt = false;
    } else if (opt === false) {
      row.enabled = false;
      row.needsPrompt = false;
    } else {
      row.enabled = false;
      row.needsPrompt = true;
    }
  }
  return plan;
}

export function needsFormattingOptInPrompts(plan: FormattingItemPlan): boolean {
  return Object.values(plan).some((row) => row.needsPrompt);
}

export function formattingApplyFlags(plan: FormattingItemPlan): {
  titlePage: boolean;
  inTextCitations: boolean;
  bibliography: boolean;
} {
  return {
    titlePage: plan.titlePage.enabled,
    inTextCitations: plan.inTextCitations.enabled,
    bibliography: plan.bibliography.enabled,
  };
}

export function evaluateFormattingComplete(
  result: FlowFormattingResult,
  plan: FormattingItemPlan,
): boolean {
  if (plan.titlePage.enabled && !result.paper.titlePage) return false;
  if (plan.inTextCitations.enabled) {
    const hasCites =
      result.insertedCitations.length > 0 ||
      (result.uncertainCitations?.length ?? 0) > 0 ||
      result.paper.sections.some((section) => /\([^)]{2,}\)/.test(section.text));
    if (!hasCites && plan.inTextCitations.required) return false;
    if (plan.inTextCitations.required && result.insertedCitations.length === 0 && !hasCites) return false;
  }
  if (plan.bibliography.enabled) {
    const lines = result.paper.referenceLines ?? [];
    if (!lines.length) return false;
  }
  return true;
}

export const FORMATTING_ITEM_LABELS: Record<FormattingStageItem, string> = {
  titlePage: "Title page",
  inTextCitations: "In-text citations",
  bibliography: "Bibliography / Works Cited",
};

export function setAssignmentFormattingStyleOnProgress(
  progress: FlowChecksProgress,
  style: string,
): FlowChecksProgress {
  return {
    ...progress,
    formattingStage: {
      ...progress.formattingStage,
      style,
      styleFromAssignment: true,
    },
  };
}

export function setFormattingStyleOnProgress(
  progress: FlowChecksProgress,
  choice: FormattingStyleChoice,
  fromAssignment = false,
): FlowChecksProgress {
  return {
    ...progress,
    formattingStage: {
      ...progress.formattingStage,
      style: styleChoiceToCitationStyle(choice),
      styleFromAssignment: fromAssignment,
    },
  };
}

export function setFormattingOptInOnProgress(
  progress: FlowChecksProgress,
  optIns: Partial<Record<FormattingStageItem, boolean>>,
): FlowChecksProgress {
  return {
    ...progress,
    formattingStage: {
      ...progress.formattingStage,
      optIns: { ...progress.formattingStage?.optIns, ...optIns },
    },
  };
}

export function markFormattingStageComplete(progress: FlowChecksProgress, complete: boolean): FlowChecksProgress {
  return {
    ...progress,
    formattingStage: { ...progress.formattingStage, complete },
  };
}

/** Student prose before formatting (for regression tests). */
export function sectionProseMap(drafts: Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(drafts)) {
    out[key] = (raw ?? "").replace(/\s+/g, " ").trim();
  }
  return out;
}

/** Citations may add parentheticals only — no other edits. */
export function proseChangesBeyondCitations(
  before: Record<string, string>,
  after: Record<string, string>,
): boolean {
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[key] ?? "";
    const b = after[key] ?? "";
    if (a === b) continue;
    const stripped = b.replace(/\s*\([^)]{2,120}\)(?=[.!?]|$)/g, "").replace(/\s+/g, " ").trim();
    if (stripped !== a.replace(/\s+/g, " ").trim()) return true;
  }
  return false;
}
