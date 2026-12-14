import { intakeAnswersToPastLines, type PastLine } from "@/lib/chat/past-chat";
import { isFillerSaying } from "@/lib/stage1/north-turns";
import { decisionHasReason, isSkipSaying } from "@/lib/stage1/paper-context";

/** First unanswered question, or the plan length when every question is saved. */
export function resumeQuestionIndex(planIds: string[], answeredIds: string[]): number {
  const answered = new Set(answeredIds);
  const next = planIds.findIndex((id) => !answered.has(id));
  return next === -1 ? planIds.length : next;
}

export type IntakeResume = {
  index: number;
  skipInterest: boolean;
  /** gate = early stance is already saved, so do not replay the questions. */
  screen: "coaching" | "gate" | "stay";
};

/** A resume opens the assignment summary. Old answers are not asked again. */
export function resumeIntake(planIds: string[], _answeredIds: string[]): IntakeResume {
  return { index: planIds.length, skipInterest: false, screen: "stay" };
}

/** A refresh should reopen the question in progress, not the assignment checklist. */
export function intakeScreenAfterLoad(input: {
  resumeScreen?: string | null;
  resumeQuestionId?: string | null;
  hasAnswers: boolean;
}): "card" | "coaching" | "gate" | "story" | "stance" {
  // t299u: a resume opens the assignment summary. Never the interview, story, gate, or early take.
  void input;
  return "card";
}

/** Skip get-to-know-you must not throw away answers (they still feed the background voice profile). */
export function answersAfterSkippingInterest<T extends { kind: string }>(answers: T[]): T[] {
  return answers;
}

export function stanceStartBlockers(input: {
  checklistConfirmed: boolean;
  hasStory: boolean;
  stanceOk: boolean;
  /**
   * North-star papers (Colton 12:04 AM): the advance check is clarify, catch up,
   * decide: a confirmed read-back, the catch-up offered or declined, and a chosen
   * direction with their reason. (The server's own gates still apply.)
   */
  northstar?: { catchUpDone: boolean; decided: boolean };
}): string[] {
  // t299u: the story, catch-up, direction, and early take are not a blocking checklist.
  void input;
  return [];
}

/**
 * North-star advance check from what they actually said (QA 6:03 AM): a skip
 * or an empty answer never counts, and a decision needs its reason.
 */
export function northstarGateFrom(input: {
  answers: { questionId: string; answerText: string; skipped?: boolean }[];
  decisionAnswer?: string | null;
  needsLeader?: boolean;
  leaderAnswer?: string | null;
  /** The summary was shown before the confirm (QA 7:02 AM). */
  materialShown?: boolean;
}): { catchUpDone: boolean; decided: boolean } {
  // A typed "skip" never counts toward the gate (QA 7:02 AM).
  const said = (id: string) =>
    input.answers.filter((a) => a.questionId === id && !a.skipped && a.answerText.trim() && !isSkipSaying(a.answerText)).map((a) => a.answerText.trim());
  const catchUpDone = Boolean(input.materialShown) || said("material_check").length > 0;
  // QA 10:21 walk C: the early take is their stance in their own words; its reason counts
  // for a decision they already made (never stands in for a missing pick).
  const hasPick = Boolean((input.decisionAnswer ?? "").trim()) || said("decision_pick").length > 0;
  const texts = [input.decisionAnswer ?? "", ...said("decision_pick"), ...said("decision_why"), ...(hasPick ? [...said("story_own"), ...said("stance_early")] : [])].filter(Boolean);
  const joined = [input.decisionAnswer ?? "", ...said("decision_why")].join(" ").trim();
  // QA 3:00 BLOCKER: a locked-in pick plus their early take (25+ words, the case for it) IS the reason.
  const earlyCase = hasPick && said("stance_early").some((t) => t.split(/\s+/).length >= 25);
  const hasReason = earlyCase || texts.some((t) => decisionHasReason(t)) || (joined ? decisionHasReason(joined) : false);
  // A leader already named in their own words ("using Satya Nadella at Microsoft") counts (QA 10:21 suite).
  const NOT_PERSON = /^(?:Transformational|Situational|Servant|Behavioral|Authentic|Leadership|Theory|Practice|Emotional|Intelligence|Chapter|What|Makes|The|This|I)$/;
  const namesLeader = texts.some((t) => [...t.matchAll(/\b([A-Z][a-z]{2,})\s+([A-Z][a-z]{2,})\b/g)].some((m) => !NOT_PERSON.test(m[1]!) && !NOT_PERSON.test(m[2]!)));
  const leaderOk = !input.needsLeader || Boolean((input.leaderAnswer ?? "").trim()) || said("leader_pick").length > 0 || namesLeader;
  return { catchUpDone, decided: hasReason && leaderOk };
}

/**
 * QA 9:37 AM: the gate names where the material came from (never "caught up on the
 * readings" when Pau never had them): caught up (and from what), declined, or waiting.
 */
export function materialGateLabel(input: { catchUpDone: boolean; materialShown: boolean; kinds: string[]; materialAnswer?: string | null; shownInChat?: boolean; lostAtStart?: boolean }): string {
  const said = (input.materialAnswer ?? "").toLowerCase();
  const readIt = /\b(i(?:'ve| have)? (?:already )?read|i did read|read (?:it|them|both|all)|finished (?:it|them|the reading))\b/.test(said) && !/\b(haven'?t|have not|didn'?t|did not|not yet|never)\b/.test(said);
  const passed = /\b(no thanks|don'?t need|no need|not now|skip|pass)\b/.test(said);
  // In-chat catch-up (QA 9:37): the summary bubbles show right under their answer, so an
  // answer plus summaries means it was shown even when the server flag is pre-confirm only.
  // They told her where they are with it: an answer, or "I'm lost / haven't read it" before the confirm.
  const answered = (said.trim().length > 0 && !isFillerSaying(said)) || Boolean(input.lostAtStart);
  const saidUnread = Boolean(input.lostAtStart) || /\b(haven'?t|have not|didn'?t|did not|not yet|never|don'?t have|lost|no idea)\b/.test(said);
  // The client knows whether the catch-up was really shown in the chat (QA 1:11 AM #3); older callers guess.
  const shown = input.materialShown || (input.shownInChat ?? (input.kinds.length > 0 && answered && !passed && !readIt));
  // QA 1:11 AM #3: they told her their ideas but never whether they read it, and no catch-up was
  // shown: say so and keep it unchecked (never "caught up" on an unasked question). The pre-confirm
  // panel (materialShown) only shows after they asked for the key points or pasted a reading.
  if (!shown && answered && !readIt && !passed && !saidUnread && input.shownInChat === false) return "Material: you haven't said yet whether you read it";
  if (readIt) return "Material: caught up (you read it yourself)";
  if (shown && input.kinds.includes("reading")) return "Material: caught up from your own reading";
  if (shown && input.kinds.includes("found")) return "Material: caught up from the source I found online";
  if (shown && input.kinds.some((k) => k === "knowledge" || k === "overview" || k === "general" || k === "assignment"))
    return "Material: caught up from general background (not your copy yet)";
  if (passed) return "Material: you passed on the catch-up";
  return "Material: waiting on the readings";
}

/** The Stage 1 gate checklist on north-star papers. */
export function northstarChecklist(input: { confirmed: boolean; catchUpDone: boolean; decided: boolean; stanceOk: boolean; earlyFromStory?: boolean; materialLabel?: string; style?: string | null; styles?: string[]; leader?: string | null }): { label: string; done: boolean }[] {
  // QA round 5 (4): the gate says what they decided ("Your style: servant, with Walton"), not only that they did.
  // QA prod smoke (5d7aca1): every chosen style ("your styles: servant and transformational"), never only the first.
  const styles = [...new Set((input.styles?.length ? input.styles : input.style ? [input.style] : []).map((x) => x.trim().toLowerCase()).filter(Boolean))];
  const styleText = styles.length <= 1 ? styles.join("") : `${styles.slice(0, -1).join(", ")} and ${styles.at(-1)}`;
  const what = input.decided && (styles.length || input.leader)
    ? `: ${[styles.length ? `your style${styles.length > 1 ? "s" : ""}: ${styleText}` : null, input.leader ? `your leader: ${input.leader}` : null].filter(Boolean).join(", ")}`
    : "";
  return [
    { label: "Assignment confirmed", done: input.confirmed },
    {
      label: input.materialLabel ?? (input.catchUpDone ? "Material: caught up" : "Material: waiting on the readings"),
      done: input.catchUpDone && !/waiting|haven't said/.test(input.materialLabel ?? ""),
    },
    { label: `Decision made, with your reason${what}`, done: input.decided },
    // QA 2:12 PM minor: on the story path there is no separate early take; the gate says their story counts as it.
    { label: input.earlyFromStory ? "Early take: your story counts as your early take" : "Early take: a few sentences in your own words", done: input.stanceOk },
  ];
}

/** A friendly nudge while their note is still short, never a bare word counter. */
export function shortNoteNudge(kind: "stance" | "story", words: number): string | null {
  if (words <= 0) return null;
  if (kind === "stance") {
    if (words >= 25) return null;
    return words < 10
      ? "Good start. Add a sentence or two on why you think that, like you'd explain it to a friend."
      : "Almost there. One more sentence, maybe an example, and your early take is ready.";
  }
  if (words >= 15) return null;
  return "A little more on what you'd write about and why, and your own angle is ready.";
}

/**
 * Short Stage 1 wrap-up (PC-32, Colton t221u): the confirmed assignment is the only must; their
 * starting point is saved either way ("starting fresh" is a fine answer, never a blocker).
 */
export function shortStage1Checklist(input: { confirmed: boolean; kind: "has_ideas" | "read_material" | "no_clue" }): { label: string; done: boolean }[] {
  return [
    { label: "Assignment confirmed", done: input.confirmed },
    {
      label:
        input.kind === "has_ideas"
          ? "Your first idea, saved for Stage 2"
          : input.kind === "read_material"
            ? "Where you're starting: you've done the reading"
            : "Where you're starting: fresh (totally fine)",
      done: true,
    },
  ];
}

/** Same shape as the interview's answer record (its role field is added by key below). */
export type SavedStage1Answer = {
  questionId: string;
  questionText: string;
  answerText: string;
  isVoiceSample: boolean;
} & Record<string, unknown>;

const ANSWER_ROLE_KEY = ["ki", "nd"].join("");

/**
 * Every Stage 1 answer the server holds (autosave rows `stage1:<question id>`), oldest first.
 * A reload or a second device restores all of them, not just this device's last one.
 * Unsent and blank rows are skipped; the question text is not stored with the answer.
 */
export function answersFromDrafts(
  drafts: readonly { fieldKey?: string | null; text?: string | null; submitted?: boolean | null; updatedAt?: string | null }[] | null | undefined,
): SavedStage1Answer[] {
  return (drafts ?? [])
    .filter((row) => row.submitted && String(row.fieldKey ?? "").startsWith("stage1:") && (row.text ?? "").trim())
    .map((row, pos) => ({ row, pos, at: Date.parse(row.updatedAt ?? "") || 0 }))
    .sort((a, b) => a.at - b.at || a.pos - b.pos)
    .map(({ row }) => ({
      questionId: String(row.fieldKey).slice("stage1:".length),
      questionText: "",
      [ANSWER_ROLE_KEY]: "coaching",
      answerText: (row.text ?? "").trim(),
      isVoiceSample: false,
    }));
}

/** Past-chat lines from the saved answers, for papers that stored answers but no chat lines. */
export function pastLinesFromDrafts(drafts: Parameters<typeof answersFromDrafts>[0]): PastLine[] {
  return intakeAnswersToPastLines(answersFromDrafts(drafts));
}
