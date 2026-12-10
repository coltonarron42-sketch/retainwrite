export const AI_CHECKER_RUBRIC_EMPTY_WARNING =
  "Add your rubric for a far better grade. Without it, Pau grades against general goals.";

export const AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE =
  "Graded without your rubric. Add it for a far better grade.";

/** Shown on the result when gradeSource is heuristic (full model grade was unavailable). */
export const AI_CHECKER_HEURISTIC_GRADE_NOTE =
  "This is a quick estimate because full grading was unavailable.";

export const AI_CHECKER_PAU_PANEL_HEADLINE = "Put your own thinking back into this paper";

export const AI_CHECKER_PAU_PANEL_BODY =
  "Professor Pau coaches you section by section, starting with the spots above. You write every sentence, so you know what you’re saying and can explain it.";

export const AI_CHECKER_IMPROVE_CTA = "Want help making it better?";

export const AI_CHECKER_NEXT_THREE_STEPS_HEADING = "Your next three steps";

/** Design-approved copy from the AI Check concepts brief. */
export const AI_CHECKER_NEXT_THREE_STEPS = [
  "Start with the biggest gap Pau flagged in the rubric above.",
  "Put your own example, reason, and sentence back into that section.",
  "Keep revising section by section until you can explain every claim out loud.",
] as const;

export const AI_CHECKER_PENDING_CLAIM_STORAGE_KEY = "rw_ai_checker_pending_claim_v1";

export const AI_CHECKER_CLAIM_PATH = "/ai-checker/claim";