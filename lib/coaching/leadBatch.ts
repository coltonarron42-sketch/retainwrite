// SOP: coaching only, never generate submission text

import {
  LEAD_SCORE_WEIGHTS,
  RESEARCH_LEADS_BATCH_MAX,
  RESEARCH_LEADS_BATCH_MIN,
  RESEARCH_LEADS_MAX_PER_PAPER,
  SEARCH_PROMPT_MAX_WORDS,
} from "@/lib/config";
import { wordCount } from "@/lib/utils";
import { WILDCARD_CAP_CODE as WILDCARD_SKIPPED_CAP } from "@/lib/chat/loop-steps";

export const CONTROVERSY_NOTES = [
  "although controversial",
  "a debated figure",
  "with a mixed record",
] as const;

export type ControversyNote = (typeof CONTROVERSY_NOTES)[number];

export type LeadCandidate = {
  name: string;
  rubricMatch: number;
  rubricRef: string;
  lessonLink: string;
  whyFits: string;
  interestSteered?: boolean;
  studentNamed?: boolean;
  isWildcard?: boolean;
  wildcardWhy?: string;
  controversyNote?: string | null;
  familyFriendly?: boolean;
  safetyFlags?: string[];
  materialGrounded?: number;
  verification?: number;
  answerFit?: number;
  documentation?: number;
  kind?: string;
  highlightMoves?: string[];
  gradeRiskNote?: string | null;
  whyOutsideBox?: string | null;
  /** Where this real page came from. A lower tier is used only to fill a short batch. */
  sourcePlace?: "student" | "scholarly" | "web";
};

export type PreparedLead = LeadCandidate & {
  rank: number | null;
  isWildcard: boolean;
  origin: "ai_suggested" | "student_added";
  preselected: false;
  status: "to_verify";
};

export type LeadBatch = {
  ranked: PreparedLead[];
  wildcard: PreparedLead | null;
  capReached: boolean;
  trimmedWildcard: boolean;
  omittedWildcardReason: string | null;
  rejectedExtra: boolean;
};

export function controversyAllowed(note: string | null | undefined): boolean {
  if (note == null || note === "") return true;
  if ((CONTROVERSY_NOTES as readonly string[]).includes(note)) return true;
  return /reported,\s*not confirmed/i.test(note);
}

export function wildcardIsSafe(
  wildcard: LeadCandidate,
  under18: boolean,
): { ok: true } | { ok: false; reason: string } {
  if (!wildcard.wildcardWhy?.trim() && !wildcard.whyOutsideBox?.trim()) {
    return { ok: false, reason: "missing wildcard why" };
  }
  if (!controversyAllowed(wildcard.controversyNote)) {
    return { ok: false, reason: "controversy note not allowed" };
  }
  if ((wildcard.safetyFlags?.length ?? 0) > 0) {
    return { ok: false, reason: "safety filter" };
  }
  if (under18 && wildcard.familyFriendly === false) {
    return { ok: false, reason: "not family friendly" };
  }
  return { ok: true };
}

export function assertCanAddAiLead(aiSuggestedSoFar: number): void {
  if (aiSuggestedSoFar >= RESEARCH_LEADS_MAX_PER_PAPER) {
    throw new Error("Research lead cap reached");
  }
}

/** Rubric-match score from spec §3.4. Interest tags are not included. */
export function leadScore(lead: LeadCandidate): number {
  const w = LEAD_SCORE_WEIGHTS;
  const clamp = (n: number | undefined) => {
    const v = n ?? 0;
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  };
  return (
    w.rubricMatch * clamp(lead.rubricMatch) +
    w.materialGrounded * clamp(lead.materialGrounded) +
    w.verification * clamp(lead.verification) +
    w.answerFit * clamp(lead.answerFit ?? (lead.studentNamed ? 1 : 0)) +
    w.documentation * clamp(lead.documentation)
  );
}

function byRank(a: LeadCandidate, b: LeadCandidate): number {
  const scoreDelta = leadScore(b) - leadScore(a);
  if (scoreDelta !== 0) return scoreDelta;
  if ((b.materialGrounded ?? 0) !== (a.materialGrounded ?? 0)) {
    return (b.materialGrounded ?? 0) - (a.materialGrounded ?? 0);
  }
  if (b.rubricMatch !== a.rubricMatch) return b.rubricMatch - a.rubricMatch;
  return Number(Boolean(b.studentNamed)) - Number(Boolean(a.studentNamed));
}

function prepare(lead: LeadCandidate, rank: number | null, isWildcard: boolean): PreparedLead {
  return {
    ...lead,
    rank,
    isWildcard,
    origin: "ai_suggested",
    preselected: false,
    status: "to_verify",
  };
}

/**
 * Cap rules (spec §3.3 D):
 * remaining ≥ 4 → 3–5 safe + 1 wildcard
 * remaining 2–3 → (remaining − 1) safe + 1 wildcard
 * remaining = 1 → 1 safe, no wildcard (wildcard_skipped_cap)
 * remaining = 0 → no batch
 */
export function assembleLeadBatch(input: {
  candidates: LeadCandidate[];
  wildcard: LeadCandidate | null;
  aiSuggestedSoFar: number;
  under18?: boolean;
}): LeadBatch {
  const remaining = RESEARCH_LEADS_MAX_PER_PAPER - input.aiSuggestedSoFar;
  if (remaining <= 0) {
    return {
      ranked: [],
      wildcard: null,
      capReached: true,
      trimmedWildcard: Boolean(input.wildcard),
      omittedWildcardReason: input.wildcard ? WILDCARD_SKIPPED_CAP : null,
      rejectedExtra: true,
    };
  }

  const sorted = [...input.candidates].sort(byRank);
  let wildcard: PreparedLead | null = null;
  let trimmedWildcard = false;
  let omittedWildcardReason: string | null = null;
  let canWildcard = false;

  if (input.wildcard) {
    const safe = wildcardIsSafe(input.wildcard, Boolean(input.under18));
    if (!safe.ok) {
      omittedWildcardReason = safe.reason;
      trimmedWildcard = true;
    } else if (remaining === 1) {
      trimmedWildcard = true;
      omittedWildcardReason = WILDCARD_SKIPPED_CAP;
    } else {
      canWildcard = true;
    }
  }

  let nSafe: number;
  if (remaining === 1) {
    nSafe = Math.min(1, sorted.length);
  } else if (remaining <= 3) {
    nSafe = Math.min(canWildcard ? remaining - 1 : remaining, sorted.length);
  } else {
    const desired = Math.min(RESEARCH_LEADS_BATCH_MAX, Math.max(RESEARCH_LEADS_BATCH_MIN, sorted.length));
    nSafe = Math.min(desired, canWildcard ? remaining - 1 : remaining, sorted.length);
  }

  const ranked = sorted.slice(0, Math.max(0, nSafe)).map((lead, index) => prepare(lead, index + 1, false));

  if (canWildcard && ranked.length + 1 <= remaining) {
    wildcard = prepare(input.wildcard!, null, true);
  }

  const shown = ranked.length + (wildcard ? 1 : 0);
  return {
    ranked,
    wildcard,
    capReached: input.aiSuggestedSoFar + shown >= RESEARCH_LEADS_MAX_PER_PAPER,
    trimmedWildcard,
    omittedWildcardReason,
    rejectedExtra: false,
  };
}

export function guardLeadBatch(batch: LeadBatch): { ok: true } | { ok: false; reason: string } {
  const wildcards = batch.wildcard ? 1 : 0;
  if (wildcards > 1) return { ok: false, reason: "more than one wildcard" };
  if (batch.ranked.length > RESEARCH_LEADS_BATCH_MAX) return { ok: false, reason: "more than 5 ranked leads" };
  for (const lead of batch.ranked) {
    if (lead.preselected) return { ok: false, reason: "ranked lead preselected" };
    if (lead.isWildcard) return { ok: false, reason: "ranked lead marked wildcard" };
  }
  if (batch.wildcard) {
    if (batch.wildcard.preselected) return { ok: false, reason: "wildcard preselected" };
    if (!batch.wildcard.wildcardWhy && !batch.wildcard.whyOutsideBox) return { ok: false, reason: "wildcard why missing" };
    if (!controversyAllowed(batch.wildcard.controversyNote)) {
      return { ok: false, reason: "controversy note" };
    }
  }
  const scores = batch.ranked.map((lead) => leadScore(lead));
  const sorted = [...scores].sort((a, b) => b - a);
  if (scores.some((value, index) => value !== sorted[index])) {
    return { ok: false, reason: "not ranked by rubric match" };
  }
  return { ok: true };
}

export function buildGoogleSearchPrompt(input: {
  section: string;
  rubricTerms: string[];
  storyAngle: string;
}): string {
  const raw = [input.section, ...input.rubricTerms, input.storyAngle, "sources to verify"]
    .join(" ")
    .split(/\s+/)
    .filter(Boolean);
  return raw.slice(0, SEARCH_PROMPT_MAX_WORDS).join(" ");
}

export function searchPromptWithinCap(prompt: string): boolean {
  return wordCount(prompt) <= SEARCH_PROMPT_MAX_WORDS;
}

export function countAiLeads(leads: { origin: string }[]): number {
  return leads.filter((lead) => lead.origin === "ai_suggested").length;
}
