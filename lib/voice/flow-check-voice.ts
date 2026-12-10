import { readScoped, writeScoped } from "@/lib/local/user-scope";
import {
  appendVoiceArchive,
  voiceThreadAfterCall,
  type VoiceThreadLine,
} from "@/lib/voice/drafting-voice-transcript";

export type FlowCheckFlagVoiceContext = {
  id: string;
  sectionTitle: string;
  reason: string;
  suggestion: string | null;
  structureNote: string | null;
  leadIn: string | null;
  currentSentence: string;
};

/** Pau's coaching line(s) for the active flag (not the student's sentence). */
export function flowCheckRecommendationText(flag: FlowCheckFlagVoiceContext): string {
  return [flag.reason, flag.structureNote, flag.suggestion, flag.leadIn].filter((line): line is string => Boolean(line?.trim())).join(" ");
}

/** Relay `setScreen` copy: flow-check context; coaching only. */
/** First spoken turn after connect: must name the flag tip, not drafting/conclusion chat. */
export const FLOW_CHECK_FIRST_TURN_HINT =
  "The student opened voice on this flow-check flag. In one or two short sentences, name the recommendation (the tip) in your own words and invite them to talk it through. Do not open with conclusion, drafting, or section-transition small talk. Never write their revised sentence for them.";

export function flowCheckVoiceBoot(flag: FlowCheckFlagVoiceContext): { screen: string; spoken: string } {
  return { screen: flowCheckVoiceScreenText(flag), spoken: flowCheckRecommendationText(flag) };
}

export function flowCheckVoiceScreenText(flag: FlowCheckFlagVoiceContext): string {
  const reco = flowCheckRecommendationText(flag);
  return [
    `Flow check · ${flag.sectionTitle}`,
    `Flagged sentence: "${flag.currentSentence}"`,
    reco ? `Recommendation: ${reco}` : null,
    "Coaching only: talk through the recommendation. The student edits the revision box and taps Fix when ready. Never write or save their sentence for them.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function flowCheckVoiceArchiveKey(paperId: string, flagId: string) {
  return `flow-check:voice:${paperId}:${flagId}`;
}

export function readFlowCheckVoiceArchive(paperId: string, flagId: string): VoiceThreadLine[] {
  try {
    const raw = readScoped(flowCheckVoiceArchiveKey(paperId, flagId));
    const parsed = JSON.parse(raw ?? "null") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is VoiceThreadLine =>
        Boolean(row && typeof row === "object" && (row as VoiceThreadLine).who && typeof (row as VoiceThreadLine).text === "string"),
    );
  } catch {
    return [];
  }
}

export function writeFlowCheckVoiceArchive(paperId: string, flagId: string, lines: VoiceThreadLine[]) {
  writeScoped(flowCheckVoiceArchiveKey(paperId, flagId), JSON.stringify(lines));
}

export function archiveFlowCheckVoiceCall(
  paperId: string,
  flagId: string,
  live: { who: "you" | "pau"; text: string; saved?: boolean; cancelled?: boolean }[],
  revisionInBox: string,
): VoiceThreadLine[] {
  const saved = revisionInBox.trim() ? [revisionInBox.trim()] : [];
  return voiceThreadAfterCall(live, saved);
}

export function mergeFlowCheckVoiceArchive(prev: VoiceThreadLine[], block: VoiceThreadLine[]): VoiceThreadLine[] {
  return appendVoiceArchive(prev, block);
}