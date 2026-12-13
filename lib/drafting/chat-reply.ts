const SHORT_REPLY_RE =
  /^(?:(?:yes|yep|yeah|yup|sure|ok|okay)(?:\s+(?:pau|please|thanks|thank you|ready|i'm ready|im ready|i am ready|go ahead|apply it|apply formatting|let's do it|lets do it|sounds good))?|(?:no|nope)(?:\s+(?:pau|thanks|thank you|not yet))?|not yet|ready|i'm ready|im ready|i am ready|go ahead|apply it|let's do it|lets do it|sounds good|got it|makes sense|wait|hold on|one sec|one moment|thanks|thank you|thanks pau|thank you pau|hi|hello|hey|hey pau)$/;

const FIRST_PERSON_CLAIM_RE =
  /\b(?:i\s+(?:believe|think|argue|claim|learned|saw|felt|noticed|experienced|agree|disagree|support|oppose|found|observed)|in\s+my\s+(?:experience|view|opinion|life|work|school|community)|my\s+(?:thesis|argument|claim|stance|point|view)\s+(?:is|shows|proves))\b/i;

const DIRECT_TO_PAU_RE =
  /\bpau\b|\b(?:can|could|will|would|did|do|does|are|have|were)\s+you\b|\bwhat\s+(?:do|did|will|would|can|are)\s+you\b|\bhow\s+(?:do|did|will|would|can)\s+you\b|\byou\s+(?:mean|change|apply|format|help|check|explain|want|need|ready)\b/i;

const PROCESS_QUESTION_RE =
  /^(?:what|what's|whats|how|where|when|should|do|does|did|is|are|can)\b.*\b(?:next|done|ready|format|formatting|export|download|change|changes|citation|citations|title page|bibliography|flow|flag|flags|step|save|saved|mean|do here|do now|write next|go next)\b/i;

export const CHAT_REPLY_IN_DRAFT_NOTE =
  "That sounds like a reply to me, not a sentence for your paper. Tell me what you want to do next, or write your next sentence when you're ready.";

/**
 * True only for short conversational turns or direct Pau/process questions that are not paper prose.
 * Conservative by design: returns false whenever text could be a real sentence for the paper.
 */
export function isConversationalReply(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const clean = trimmed
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'\s?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) return false;

  const withoutQ = clean.replace(/\?/g, "").trim();
  const words = withoutQ ? withoutQ.split(" ") : [];

  if (words.length <= 6 && SHORT_REPLY_RE.test(withoutQ)) {
    return true;
  }

  if (trimmed.endsWith("?") && words.length <= 18 && trimmed.length <= 140) {
    if (FIRST_PERSON_CLAIM_RE.test(withoutQ)) return false;
    if (DIRECT_TO_PAU_RE.test(withoutQ) || PROCESS_QUESTION_RE.test(withoutQ)) {
      return true;
    }
  }

  return false;
}
