// SOP: coaching only, never generate submission text

/** Split Pau's optional trailing "Want help…?" offer from the coaching line. */
export function splitCitationCoachHelpOffer(message: string): { lead: string; helpLabel: string | null } {
  const trimmed = message.replace(/\s+/g, " ").trim();
  const match = trimmed.match(/^([\s\S]*?)(\sWant help[^?]*\?)\s*$/i);
  if (!match) return { lead: trimmed, helpLabel: null };
  return { lead: match[1]!.trim(), helpLabel: match[2]!.trim() };
}