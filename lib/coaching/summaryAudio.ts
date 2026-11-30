// SOP: coaching only, never generate submission text.

import { spokenScriptOk } from "@/lib/coaching/sourceSummary";

/**
 * Optional source-summary audio uses the existing Grok Voice / xAI TTS path
 * (`/api/voice/tts`, iris). Generated on play, never stored. No Chirp, no new vendor.
 */
export const SUMMARY_AUDIO_VENDOR = "xai" as const;
export const SUMMARY_AUDIO_PATH = "/api/voice/tts";

export function canPlaySummaryAudio(input: {
  spokenScript: string;
  excerpt: string;
  voiceOn?: boolean;
}): boolean {
  if (input.voiceOn === false) return false;
  return spokenScriptOk(input.spokenScript, input.excerpt);
}
