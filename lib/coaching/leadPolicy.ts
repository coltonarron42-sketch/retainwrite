// SOP: coaching only, never generate submission text.

/** When Stage 2 may offer research leads (spec §16). Never offered cold. */

export type SectionKindLike = string;

export function isIntroOrConclusion(kind: SectionKindLike | null | undefined): boolean {
  const k = (kind ?? "").trim().toLowerCase();
  return k === "intro" || k === "introduction" || k === "conclusion";
}

export function isBodySection(kind: SectionKindLike | null | undefined): boolean {
  const k = (kind ?? "").trim().toLowerCase();
  return k === "body" || k.startsWith("body");
}

/**
 * Default lead offering: body sections and rubric-required-source sections.
 * Intro and conclusion only when the student asks, unless the rubric requires sources.
 */
export function offersLeadsByDefault(input: {
  kind: SectionKindLike | null | undefined;
  mode: "lesson" | "memory";
  rubricRequiresSources?: boolean;
  requested?: boolean;
}): boolean {
  if (input.requested) return true;
  if (input.rubricRequiresSources) return true;
  if (isIntroOrConclusion(input.kind)) return false;
  if (input.mode === "memory") return false;
  return isBodySection(input.kind) || input.mode === "lesson";
}

/** Leads are due only after a probe idea (or an explicit request) and only when the section offers them. */
export function leadsAreDue(input: {
  loopStep: string;
  hasProbeIdea: boolean;
  offersLeads: boolean;
}): boolean {
  if (!input.offersLeads) return false;
  if (!input.hasProbeIdea) return false;
  return input.loopStep === "search";
}

export function rubricTextRequiresSources(assignmentText: string | null | undefined): boolean {
  const t = assignmentText ?? "";
  return /\b((required|minimum of|at least|must (use|include|cite)|include)\s+(\d+\s+)?(scholarly\s+)?sources?|scholarly sources required|cite at least)\b/i.test(
    t,
  );
}
