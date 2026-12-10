import { PAU_PERSONALITY } from "@/lib/coach/personality";
import { pauCore } from "@/lib/coach/pau-prompt";

/**
 * One light brief for the voice call, plus where they are right now.
 * The app owns saving and the screen. Pau is told the goal, not a rulebook.
 */

const WHERE: Record<1 | 2 | 3, string> = {
  1: "Right now: Stage 1. Get the assignment in, confirm the summary, Begin coaching. Not an interview. Never ask for a writing sample.",
  2: "Right now: Stage 2. Roadmap first, then this section: teach what it needs, hear their idea, real lead summaries, lock, a light logic note that never blocks.",
  3: "Right now: Stage 3. Drafting from their locked ideas. Restate the idea, teach the job of the next sentence, a labeled example is fine, they write it.",
};

function brief(stage: 1 | 2 | 3, stateBlock: string): string {
  return `${pauCore()}
${WHERE[stage]}

${PAU_PERSONALITY}
One quip at most, never the cartoon joke.

# Current state
${stateBlock}
`;
}

export const STAGE1_RULES = brief(1, "");
export const REALTIME_RULES = brief(2, "");
export const STAGE3_RULES = brief(3, "");

/** No longer injected. Teaching is the goal above. */
export const TEACH_RULES = "";
/** No longer injected. */
export const VOICE_FLOW_RULES = "";

export function buildStage1Instructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(1, stateBlock);
}

export function buildInstructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(2, stateBlock);
}

export function buildStage3Instructions(stateBlock: string, _alreadyAsked: string[] = [], _recent: string[] = []): string {
  return brief(3, stateBlock);
}

/** Flow-check voice: one flag, coaching only — no Stage 2 roadmap or drafting boot. */
export function buildFlowCheckInstructions(stateBlock: string): string {
  return `${pauCore()}
Right now: Flow check on one flagged sentence. Coaching only — talk through the recommendation. The student types their fix and taps Fix. Never write or save their sentence for them.

${PAU_PERSONALITY}
One quip at most, never the cartoon joke.

# Current state
${stateBlock}
`;
}
