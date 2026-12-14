import { isFormattingExportReady } from "@/lib/flow-checks/formatting-stage";
import { parseFlowProgress } from "@/lib/flow-checks/progress";

/**
 * PC-28 (Colton t185u): every return opens a clean chat. Pau says ONE line,
 * picked at random, that means "we made progress: keep going, or check the
 * progress?" with the real last-locked piece ({done}) and the next one ({next}).
 * Casual, a little slangy, student-safe, in her voice. Then the student is back
 * on the exact prompt they were on.
 */
/**
 * North Star (A10, A11): no canned welcome-back pool. A return gets the paper's memory recap when there is one;
 * otherwise one plain line built from what the student finished and what is next, with no "locked" or stage words.
 */
export const WELCOME_BACK_TEMPLATES = [
  "Welcome back. {Done} is done, and {next} is next. Your progress is in your Skeleton anytime.",
] as const;

const SAMPLE_DONE = "idea 2";
const SAMPLE_NEXT = "idea 3";

export type PaperWelcomeStage =
  | "research"
  | "ready"
  | "drafting"
  | "flow_checks"
  | "formatting"
  | "export"
  | "pau_grade";

export type WelcomeFill = {
  done: string | null;
  next: string;
  ready?: boolean;
  paperStage?: PaperWelcomeStage;
  memoryRecap?: string | null;
};

/** A Ready paper has nothing left to open. Do not name a section as up next. */
export const READY_PAPER_WELCOME = "Your paper is ready on My Papers.";

/** Welcome-back copy per post-lock stage so Pau matches the paper's real stage. */
export const PAPER_STAGE_WELCOMES: Record<PaperWelcomeStage, string> = {
  research: "Pick up right here in chat.",
  ready: READY_PAPER_WELCOME,
  drafting: "Pick up where you left off from My Papers.",
  flow_checks: "Pick up right here in chat.",
  formatting: "Pick up right here in chat.",
  export: "Your paper is ready to export, right here in chat or from My Papers.",
  pau_grade: "Open My Papers to review your grade.",
};

export function stageWelcomeLine(stage: PaperWelcomeStage = "ready"): string {
  return PAPER_STAGE_WELCOMES[stage] ?? READY_PAPER_WELCOME;
}

/** Resolve the paper's real post-lock stage from resume screen, flow progress, and draft status. */
export function resolvePaperWelcomeStage(input: {
  resumeScreen?: string | null;
  flowProgressRaw?: string | null;
  hasDraft?: boolean;
  emptySection?: boolean;
  allSectionsDone?: boolean;
}): PaperWelcomeStage {
  const screen = (input.resumeScreen ?? "").trim();
  const hasFlowRaw = Boolean(input.flowProgressRaw?.trim());
  const flowProgress = hasFlowRaw ? parseFlowProgress(input.flowProgressRaw) : null;
  const flowReopened = Boolean(
    flowProgress?.formattingConfirmed && flowProgress.finalPassDone === false,
  );

  if (screen === "pau_grade") return "pau_grade";
  if (screen === "export") return flowReopened ? "flow_checks" : "export";
  if (screen === "formatting") return flowReopened ? "flow_checks" : "formatting";
  if (screen === "flow_checks") {
    if (flowReopened) return "flow_checks";
    if (flowProgress?.formattingConfirmed && isFormattingExportReady(flowProgress)) return "export";
    if (flowProgress?.finalPassDone) return "formatting";
    return "flow_checks";
  }
  if (
    input.emptySection ||
    screen === "drafting" ||
    screen === "draft" ||
    screen === "milestone" ||
    screen === "payoff"
  ) {
    return "drafting";
  }
  if (flowProgress) {
    if (flowReopened) return "flow_checks";
    if (flowProgress.formattingConfirmed && isFormattingExportReady(flowProgress)) return "export";
    if (flowProgress.finalPassDone) return "formatting";
    if (Object.keys(flowProgress.resolved).length > 0 || flowProgress.reviewSeen) return "flow_checks";
  }
  if (screen === "ready") {
    if (input.allSectionsDone === true) return "drafting";
    if (input.allSectionsDone === false) return input.hasDraft ? "drafting" : "research";
    return "ready";
  }
  if (input.hasDraft) return "drafting";
  if (input.allSectionsDone === true) return "drafting";
  if (input.allSectionsDone === false) return "research";
  return "ready";
}

function cap(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** One template filled in. {Done}/{Next} start a sentence (capitalized). */
export function fillWelcome(template: string, fill: WelcomeFill): string {
  const done = (fill.done ?? "").trim() || "a solid start";
  const next = fill.next.trim() || "the next step";
  return template
    .replace(/\{Done\}/g, cap(done))
    .replace(/\{done\}/g, done)
    .replace(/\{Next\}/g, cap(next))
    .replace(/\{next\}/g, next);
}

/** Every template, filled with a sample (tone and safety checks). */
export const WELCOME_BACK_LINES: readonly string[] = WELCOME_BACK_TEMPLATES.map((t) => fillWelcome(t, { done: SAMPLE_DONE, next: SAMPLE_NEXT }));

/** A random line for this return (index for tests). */
export function welcomeBackLine(fill: WelcomeFill, index?: number): { line: string; index: number } {
  const recap = fill.memoryRecap?.trim();
  if (recap) return { ...welcomeBackLine({ done: null, next: "", ready: true }), line: recap };
  if (fill.ready) return { line: stageWelcomeLine(fill.paperStage ?? "ready"), index: 0 };
  const n = WELCOME_BACK_TEMPLATES.length;
  const i = index === undefined ? Math.floor(Math.random() * n) : ((index % n) + n) % n;
  return { line: fillWelcome(WELCOME_BACK_TEMPLATES[i]!, fill), index: i };
}

/** A random template index that is never the one used last time (no repeat on reload). */
export function freshWelcomeIndex(last: number | null, rand: number = Math.random()): number {
  const n = WELCOME_BACK_TEMPLATES.length;
  if (n <= 1) return 0;
  if (last === null || last < 0 || last >= n) return Math.floor(rand * n) % n;
  const j = Math.floor(rand * (n - 1)) % (n - 1);
  return j >= last ? j + 1 : j;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TEMPLATE_RES = WELCOME_BACK_TEMPLATES.map(
  (t) => new RegExp(`^${esc(t).replace(/\\\{(done|Done|next|Next)\\\}/g, ".{1,120}?")}$`),
);

/**
 * PC-30 QA #4: on a finished stage (read-only look back) she never says "rolling into" a section
 * or that work is up next there: the stage is done and saved, the live work is elsewhere.
 */
export function reviewWelcomeLine(stage: number, label: string | null | undefined, paperStage: number): string {
  void stage;
  void paperStage;
  const name = (label ?? "").trim();
  const which = name ? `${name[0]!.toUpperCase()}${name.slice(1)}` : "This part";
  return `Welcome back. ${which} is done, so this is a read-only look back at what you saved.`;
}
const REVIEW_RE = /^Welcome back\. .{1,60} is done, so this is a read-only look back at what you saved\.$/;

const STAGE_WELCOME_SET = new Set<string>(Object.values(PAPER_STAGE_WELCOMES));
const MEMORY_RECAP_RE = /^Welcome back\. Your paper on [^?]+\.$/;

/** True for a filled welcome-back line (voice: the restore hold lets only this through). */
export function isWelcomeLine(text: string): boolean {
  const t = text.trim();
  return STAGE_WELCOME_SET.has(t) || TEMPLATE_RES.some((re) => re.test(t)) || REVIEW_RE.test(t) || MEMORY_RECAP_RE.test(t);
}

/** The line after a section lock, before the next section's teach. The last lock does not use it. */
export function sectionLockTransition(nextTitle: string): string {
  const next = sectionLabel(nextTitle) || "the next section";
  return `Next stop: ${next}.`;
}

/** Short labels for the fill. A student-typed title is used as typed, with no added article. */
export function sectionLabel(title: string | null | undefined): string {
  const t = (title ?? "").trim();
  if (!t) return "";
  if (/^(the|your)\b/i.test(t)) return t;
  if (/^(introduction|intro|conclusion|body|body paragraph(?: \d+)?|body \d+|counterargument)$/i.test(t)) return `the ${t}`;
  return t;
}
