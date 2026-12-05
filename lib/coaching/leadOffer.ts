// Research leads render only on a trigger. A normal idea is not one.
// SOP: coaching only, never generate submission text.

import { isIntroOrConclusion } from "@/lib/coaching/leadPolicy";

export const LEAD_OFFER =
  "If it would help, I can show a few research leads for this section, or we can keep going with what you have. Want the leads?";

const EXPLICIT =
  /\b(?:research leads?|show (?:me )?(?:some |a few )?(?:leads?|sources?|examples?)|give me (?:some |a few )?(?:leads?|sources?|examples?)|need (?:some |a few )?(?:leads?|sources?|examples?)|help (?:me )?(?:find|locate)|what (?:should|do|can) i write about|looking for (?:a |an )?(?:source|example|lead))\b/i;

const CONFUSION =
  /^(?:idk|i don'?t know|i do not know|no idea|i have no idea|not sure|i'?m stuck|im stuck|nothing|n\/a|idk what to write)[.!? ]*$/i;

const WHAT_TO_WRITE = /\bwhat (?:should|do|can) i write about\b/i;

const ACCEPT = /^(?:yes|yeah|yep|sure|ok(?:ay)?|please|want (?:the )?leads|show (?:me )?the leads)[.!? ]*$/i;
const DECLINE = /^(?:no|nope|nah|not now|no thanks|keep going|let'?s keep going|i'?ll keep going)[.!? ]*$/i;

export function explicitLeadAsk(text: string): boolean {
  return EXPLICIT.test(text.replace(/\s+/g, " ").trim());
}

/** Confusion after a probe. A usable idea is not a confusion sign. */
export function confusionSign(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return true;
  if (CONFUSION.test(t)) return true;
  if (WHAT_TO_WRITE.test(t) && !explicitLeadAsk(t)) return true;
  return false;
}

export type LeadTrigger = "batch" | "offer" | "none";

/**
 * What to do with a note on a body section.
 * Intro and conclusion never get the confusion offer.
 * A warm-up already taking this turn blocks the offer.
 */
export function leadTrigger(input: {
  kind: string | null | undefined;
  text: string;
  offerShown: boolean;
  warmUpThisTurn: boolean;
}): LeadTrigger {
  if (explicitLeadAsk(input.text)) return "batch";
  if (isIntroOrConclusion(input.kind)) return "none";
  if (!confusionSign(input.text)) return "none";
  if (input.warmUpThisTurn || input.offerShown) return "none";
  return "offer";
}

/** An idk never becomes a lock. Teach first, offer leads once, then teach the job. */
export function idkFollowUp(input: { kind: string | null | undefined; offerShown: boolean; warmed: boolean }): "unsure" | "offer" | "job" {
  const trigger = leadTrigger({ kind: input.kind, text: "idk", offerShown: input.offerShown, warmUpThisTurn: !input.warmed });
  if (trigger === "offer") return "offer";
  if (!input.warmed) return "unsure";
  return "job";
}

export type LeadReply = "accept" | "decline" | "idea";

/** A reply while the one-time offer is the question on screen. */
export function leadOfferReply(text: string): LeadReply {
  const t = text.replace(/\s+/g, " ").trim();
  if (ACCEPT.test(t) || explicitLeadAsk(t)) return "accept";
  if (DECLINE.test(t)) return "decline";
  return "idea";
}
