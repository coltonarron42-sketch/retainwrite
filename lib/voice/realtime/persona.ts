import { PAU_PERSONALITY } from "@/lib/coach/personality";
import { pauCore } from "@/lib/coach/pau-prompt";

/**
 * One light brief for the voice call, plus where they are right now.
 * The app owns saving and the screen. Pau is told the goal, not a rulebook.
 */

/**
 * One brief for every voice call. Where the student is comes from the state block as plain facts (what is written,
 * what is empty), not from stage names or steps. Pau is the same person here as in the typed chat.
 */
function brief(stateBlock: string): string {
  return `${pauCore()}

${PAU_PERSONALITY}

# Current state
${stateBlock}
`;
}

export const STAGE1_RULES = brief("");
export const REALTIME_RULES = brief("");
export const STAGE3_RULES = brief("");

/** No longer injected. Teaching is the goal above. */
export const TEACH_RULES = "";
/** No longer injected. */
export const VOICE_FLOW_RULES = "";

export function buildStage1Instructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(stateBlock);
}

export function buildInstructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(stateBlock);
}

export function buildStage3Instructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(stateBlock);
}

/** Flow-check voice: one flag, coaching only — no Stage 2 roadmap or drafting boot. */
export function buildFlowCheckInstructions(stateBlock: string): string {
  return `${pauCore()}
Right now: Flow check on one flagged sentence. Coaching only — talk through the recommendation. The student types their fix and taps Fix. Never write or save their sentence for them.

${PAU_PERSONALITY}

# Current state
${stateBlock}
`;
}
