// Detect explicit student requests for Professor Pau's grade without matching paper prose.

const NEGATION_RE =
  /\b(?:don't|dont|do not|didn't|didnt|doesn't|doesnt|won't|wont|wouldn't|wouldnt|can't|cant|cannot|no|not|never|skip|stop|hold off|without)\b/;

const BARE_COMMAND_RE =
  /^(?:please\s+)?(?:grade|score)(?:\s+(?:me|it|this|now|please|my\s+(?:paper|essay|draft|work)|this\s+(?:paper|essay|draft|work)|the\s+(?:paper|essay|draft|work)))?(?:\s+please)?$/;

const PAU_GRADE_RE =
  /^(?:(?:please|can i|could i|may i|i want to|i'd like to|id like to|let me|let's|lets|show me|give me|see|get|check|open|view)\s+){0,3}pau'?s\s+(?:grade|score)(?:\s+please)?$/;

const IMPERATIVE_ASK_RE =
  /^(?:please\s+)?(?:show|give|tell|let's\s+see|lets\s+see|let\s+me\s+see|see|get|check|open|view|run)\s+(?:me\s+)?(?:a\s+|my\s+|the\s+)?(?:grade|score)(?:\s+(?:on\s+this|for\s+this|now|please))?$/;

const FIRST_PERSON_WANT_RE =
  /^(?:i\s+(?:want|need)|i'd\s+like|id\s+like|i\s+would\s+like)\s+(?:to\s+(?:see|get|check|know|view)\s+)?(?:a\s+|my\s+|the\s+)?(?:grade|score)(?:\s+(?:on\s+this|for\s+this|now|please))?$/;

const MODAL_SELF_ASK_RE =
  /^(?:can|could|may|will|would)\s+(?:i|we)\s+(?:please\s+)?(?:see|get|check|have|know|view)\s+(?:a\s+|my\s+|the\s+|pau'?s\s+)?(?:grade|score)(?:\s+(?:on\s+this|for\s+this|now|please))?$/;

const MODAL_YOU_GRADE_RE =
  /^(?:can|could|will|would)\s+you\s+(?:please\s+)?(?:grade|score)\s+(?:me|it|this|my\s+(?:paper|essay|draft|work)|this\s+(?:paper|essay|draft|work)|the\s+(?:paper|essay|draft|work))(?:\s+please)?$/;

const MODAL_YOU_SHOW_RE =
  /^(?:can|could|will|would)\s+you\s+(?:please\s+)?(?:show|give|tell)\s+me\s+(?:a\s+|my\s+|the\s+)?(?:grade|score)(?:\s+please)?$/;

const WH_MY_GRADE_RE =
  /^(?:what's|whats|what\s+is)\s+(?:my|the)\s+(?:grade|score)(?:\s+(?:so\s+far|right\s+now|now|on\s+this))?$/;

const WH_WOULD_GET_RE =
  /^what\s+(?:(?:grade|score)\s+)?(?:would|did|do|will|might|could)\s+(?:i|this(?:\s+paper)?)\s+(?:get|earn|receive|score)(?:\s+(?:on\s+this|right\s+now))?$/;

const HOW_DID_I_DO_RE =
  /^how\s+(?:did\s+i\s+do|am\s+i\s+doing|would\s+(?:this|i|my\s+paper)\s+(?:score|grade|do))(?:\s+(?:on\s+this|so\s+far))?$/;

const POSITIVE_PATTERNS = [
  BARE_COMMAND_RE,
  PAU_GRADE_RE,
  IMPERATIVE_ASK_RE,
  FIRST_PERSON_WANT_RE,
  MODAL_SELF_ASK_RE,
  MODAL_YOU_GRADE_RE,
  MODAL_YOU_SHOW_RE,
  WH_MY_GRADE_RE,
  WH_WOULD_GET_RE,
  HOW_DID_I_DO_RE,
];

/**
 * True only when the student is asking for or requesting Pau's grade/score.
 * Rejects negations and plain paper prose that merely mentions grade or score.
 */
export function isGradeRequest(raw: string): boolean {
  const clean = raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return false;
  if (clean.split(" ").length > 14) return false;
  if (NEGATION_RE.test(clean)) return false;

  const body = clean.replace(/^(?:(?:hey|hi)\s+)?pau\s+/, "").trim();
  if (!body) return false;

  return POSITIVE_PATTERNS.some((pattern) => pattern.test(body));
}
