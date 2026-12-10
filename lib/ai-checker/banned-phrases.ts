/** Marketing and UI must never use detector-evasion language (checker spec §1). */
export const AI_CHECKER_BANNED_PHRASE_PATTERNS = [
  /\bbypass\b/i,
  /\bbeat\s+turnitin\b/i,
  /\bundetectable\b/i,
  /\bpass\s+ai\s+detection\b/i,
  /\bhumanize\b/i,
] as const;

export function findAiCheckerBannedPhrase(text: string): string | null {
  for (const pattern of AI_CHECKER_BANNED_PHRASE_PATTERNS) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}