// SOP: coaching only, never generate submission text
import { humanizeFlagLabels } from "@/lib/flow-checks/reasons";

export type FlagExplainInput = {
  type: string;
  reason: string;
  structureNote?: string | null;
  suggestion?: string | null;
  current?: string | null;
  prev?: string | null;
  next?: string | null;
  context?: { prev?: string | null; current?: string; next?: string | null };
};

export const FLAG_REGEN_TOTAL_BUDGET_MS = 2_600;
export const FLAG_REGEN_MIN_MS = 700;
export const FLAG_REGEN_MAX_MS = 1_500;

type FlagRecallType = "previous_turn" | "reason_care";

type FlagRecallContext = {
  previousStudentTurn: string | null;
  sameFlagPreviousStudentTurn: string | null;
  earlierStudentStatements: string[];
};

export const FLAG_ASK_SYSTEM =
  'You are Professor Pau coaching a student during Flow Checks. Speak directly to the student as "I" and "you"; never refer to yourself in third person, and never narrate past exchanges, mention a log or memory, or recap earlier replies. Coaching only: never write, rewrite, or supply a replacement sentence, word, phrase, or starter wording. Anchor every detail to flagged_sentence (using sentence_before and sentence_after only as local context) and the flag\'s plain-English flag_label, reason, structureNote, and suggestion; ignore earlier flags\' sentences. Treat "Recent conversation" in paper_context as quiet background only, referencing a past turn solely when asked for recall or when personal context clearly helps. For a recall question ("what did I ask" or "why did I say..."), answer directly in first person in 1-2 sentences using previous_student_turn or earlier_student_statements without repeating student_question or recapping earlier replies, then tie one brief question to flagged_sentence. For a personal or reflective statement, respond warmly to what they shared, tie it straight to flagged_sentence, and ask one question leading back to their own wording. For a request for a word, phrase, or starter (including a bridge word or connector), answer that ask first even on a citation or thesis flag: never give, quote, or list any connector word, transition word, phrase, or starter, and never restate the question; ground your coaching in the real shift between sentence_before and flagged_sentence, choose the 2-3 best-fitting relationship families for this pair from the pool (addition, contrast, cause and effect, example, sequence, and concession) rather than reciting all six mechanically, vary your opening and closing question to fit those two lines, tell them to try their own word between sentence_before and flagged_sentence and read both sentences aloud together, and ask one focused question about which relationship links the two sentences. Otherwise answer student_question directly first, tailored to the specific question they asked about flagged_sentence (do not repeat a generic explanation of why it was flagged unless they asked for one), then connect back to one concrete adjustment they can make in their own words. Use plain flag language (never raw code names, underscore labels, or space-separated type labels like "citation claim"). Never mention Formatting, title pages, or bibliography setup. Reply in 1-2 short plain paragraphs. Return JSON {"paras": string[]}.';

export const FLAG_DIRECT_ANSWER_INSTRUCTION =
  "Direct-answer rule: your first sentence must answer student_question directly rather than repeating the flag's reason verbatim. Address the exact angle the student asked about, keep it tied to flagged_sentence,";

export const FLAG_NEUTRAL_FALLBACK =
  "Look at why this sentence was flagged, then adjust the wording in your own words. Which part feels clearest to change first?";

const FLAG_WHOLE_PROSE_WRITE =
  /\bfor me\b|\b(?:write|draft|rewrite|compose|type up)\s+(?:me\s+)?(?:the|my|this|that|an?|it|one)\s+(?:\w+\s+){0,2}(?:sentence(?!\s+starter)|paragraph|thesis|intro(?:duction)?|conclusion|essay|paper|section|body)\b|\b(?:give|send|hand|show)\s+me\s+(?:the|my|an?|a full|a whole|this|that)\s+(?:whole\s+|full\s+)?(?:sentence(?!\s+starter)|paragraph|thesis|intro(?:duction)?|conclusion|essay|paper|section|body)\b/i;

const FLAG_BRIDGE_TERM_ASK =
  /\b(?:starter|starters|connector|connectors|lead-?in|bridge\s+opening|transition\s+opening|(?:bridge|transition|opening|linking|connecting)\s+(?:word|words|phrase|phrases))\b/i;

const FLAG_REQUEST_WORD_OR_PHRASE =
  /\b(?:give|suggest|recommend|pick|use|try|start|open|begin|need|want|what|which)\b[^.?!]{0,35}\b(?:word|words|phrase|phrases)\b/i;

const FLAG_NON_BRIDGE_WORD_QUESTION =
  /\b(?:in\s+my\s+own\s+words|word\s+count|how\s+many\s+words|what\s+does\s+(?:the\s+|this\s+|that\s+)?(?:word|phrase)\b|which\s+(?:word|words|phrase|phrases)\s+(?:needs?|should\s+i\s+(?:cut|drop|remove|cite|keep|change))|(?:cut|drop|remove|shorten|delete)\s+(?:some\s+|a\s+few\s+|these\s+|the\s+)?(?:word|words|phrase|phrases))\b/i;

const FLAG_REWRITE_TARGET =
  "(?:it|this|that|(?:this|that|the|my)\\s+(?:sentence|line|part|claim|flag))";

const FLAG_REWRITE_FOR_ME_RE =
  /\b(?:rewrite|reword|rephrase|paraphrase|revise|edit|polish|fix|change|improve|redo|clean\s+up|do)\b[^.?!]{0,40}\bfor\s+me\b/i;

const FLAG_REWRITE_DIRECT_RE = new RegExp(
  `^(?:(?:can|could|would|will)\\s+you\\s+|please\\s+|pls\\s+|just\\s+|hey\\s+pau,?\\s+|pau,?\\s+)*(?:please\\s+|just\\s+)*(?:rewrite|reword|rephrase|paraphrase|fix)\\s+${FLAG_REWRITE_TARGET}\\b`,
  "i",
);

const FLAG_SOURCE_QUESTION_RE =
  /\b(?:cite|citation|source|sources|study|studies|report|article|website|news|book|journal|author|page\s+number|apa|mla|chicago|common\s+knowledge|government|federal|cdc|nih)\b/i;

const FLAG_STRUCTURE_QUESTION_RE =
  /\b(?:split|two\s+sentences|shorter|shorten|longer|combine|merge|move|order|cut|delete|remove|trim|too\s+long)\b/i;

const FLAG_THESIS_QUESTION_RE =
  /\b(?:thesis|main\s+claim|argument|central\s+point|topic\s+sentence)\b/i;

const FLAG_CLARITY_QUESTION_RE =
  /\b(?:clear|clearer|confusing|vague|strong|tone|formal|informal|mean|meaning)\b/i;

const FLAG_HELP_COACHING_ASK =
  /\bhelp\s+me\s+(?:make|fix|improve|clarify|connect|tighten|strengthen|bridge)\s+(?:this|my|the)\s+(?:sentence|line|bridge|transition|claim|part)\b/i;

const PERSONAL_REFLECTIVE_RE =
  /\b(?:i care|my grandmother|my grandfather|my mom|my dad|my mother|my father|my sister|my brother|my family|personal|to me|in my life|changed how i see|because my|because i)\b/i;

const CORE_BRIDGE_WORDS =
  "however|therefore|moreover|furthermore|consequently|meanwhile|although|nonetheless|nevertheless|for example|for instance|in addition|on the other hand|as a result|as a consequence|in contrast|by contrast|on the contrary|similarly|likewise|conversely|additionally|subsequently|in particular|specifically|even though|whereas|to begin with|for starters|at the same time|thus|hence|besides|instead(?!\\s+of\\b)";

const SHORT_BRIDGE_WORDS =
  "yet|still|though|while|since|because|first|second|third|next|finally|also|then|so|but";

const QUOTED_BRIDGE_RE = new RegExp(
  `["'“‘](?:${CORE_BRIDGE_WORDS}|${SHORT_BRIDGE_WORDS})[,;:!?]?["'”’]`,
  "i",
);

const SUGGESTED_CORE_BRIDGE_RE = new RegExp(
  `\\b(?:start(?:ing)?|open(?:ing)?|begin(?:ning)?|lead(?:ing)?|bridge|connect|try(?:ing)?|us(?:e|ing)|pick(?:ing)?|add(?:ing)?|say(?:ing)?|put(?:ting)?|like|such as|consider|word|starter|connector|phrase)\\b[^.?!\\n]{0,28}\\b(?:${CORE_BRIDGE_WORDS})\\b`,
  "i",
);

const DIRECT_SHORT_BRIDGE_RE = new RegExp(
  `\\b(?:start(?:ing)?\\s+with|open(?:ing)?\\s+with|begin(?:ning)?\\s+with|lead(?:ing)?\\s+with|(?:try|use|pick|add)\\s+(?:the\\s+word|a\\s+word\\s+like|a\\s+connector\\s+like))\\s+["'“‘]?(?:${SHORT_BRIDGE_WORDS})\\b`,
  "i",
);

export function isFlagWordOrStarterAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean || FLAG_WHOLE_PROSE_WRITE.test(clean) || FLAG_NON_BRIDGE_WORD_QUESTION.test(clean)) {
    return false;
  }
  return FLAG_BRIDGE_TERM_ASK.test(clean) || FLAG_REQUEST_WORD_OR_PHRASE.test(clean);
}

export function isFlagRewriteAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean || isFlagCoachingAsk(clean)) return false;
  return FLAG_REWRITE_FOR_ME_RE.test(clean) || FLAG_REWRITE_DIRECT_RE.test(clean);
}

export const FLAG_EXPLAIN_ORDER_INSTRUCTION =
  "Explain-first order: your first sentence must say in plain first-person words what the flag's reason says about THIS flagged_sentence (using flag.reason and flagged_sentence), then at most one sentence on what to look at, then one brief question. Do not open with source searching, hunting for articles, or citation steps.";

const FLAG_EXPLAIN_ASK_RE =
  /\b(?:what\s+does\s+(?:this|that)\s+flag\s+mean|why\s+(?:was|is)\s+(?:this|that|it)\s+flagged|why\s+did\s+(?:you|this)\s+flag|what\s+is\s+(?:this|that)(?:\s+flag)?\s+about)\b|(?:^|\b(?:please|can\s+you|could\s+you)\s+)explain(?:\s+(?:this|that|the)(?:\s+flag)?)?\s*[.?!]*$|\bexplain\s+(?:this|that|the)\s+flag\b/i;

export function isFlagExplainAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean) return false;
  if (isFlagWordOrStarterAsk(clean) || classifyFlagRecallAsk(clean) !== null) return false;
  return FLAG_EXPLAIN_ASK_RE.test(clean);
}

export function isFlagCoachingAsk(message: string): boolean {
  const clean = message.replace(/\s+/g, " ").trim();
  if (isFlagWordOrStarterAsk(clean)) return true;
  return FLAG_HELP_COACHING_ASK.test(clean) && !FLAG_WHOLE_PROSE_WRITE.test(clean);
}

export function containsSuppliedBridgeWord(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return false;
  return (
    QUOTED_BRIDGE_RE.test(clean) ||
    SUGGESTED_CORE_BRIDGE_RE.test(clean) ||
    DIRECT_SHORT_BRIDGE_RE.test(clean)
  );
}

const ALWAYS_NARRATION_PATTERNS = [
  /\bpau(?:'s|’s)\b/i,
  /\b(?:professor\s+)?pau\s+(?:said|replied|answered|pointed|noted|explained|told|suggested|mentioned|wrote)\b/i,
  /\b(?:my|your|the)\s+(?:earlier|previous|recent|last)\s+(?:reply|response|answer|recall\s+question)\b/i,
  /\brecall\s+question\b/i,
  /\b(?:conversation\s+log|chat\s+history|memory\s+log|paper\s+memory|recent\s+conversation)\b/i,
  /\b(?:from|in|according\s+to)\s+(?:my|our|the)\s+(?:memory|chat\s+log|conversation\s+log|log|history)\b/i,
  /\b(?:and\s+)?i\s+(?:answered|replied)\s+(?:that|by|with)\b/i,
  /\b(?:reply|response|answer|turn)\s+pointed\s+back\s+to\b/i,
  /\bpointed\s+back\s+to\s+(?:your|my|the)\s+(?:earlier|previous|last)\b/i,
];

const NON_RECALL_NARRATION_PATTERNS = [
  /^\s*(?:a\s+minute\s+ago\s+|earlier\s+|just\s+now\s+)?you\s+asked\b/i,
  /\byou\s+asked\s+(?:for|about|me)\b/i,
  /\byour\s+(?:earlier|previous|recent|last)\s+(?:question|request|ask)\b/i,
  /\b(?:and\s+)?i\s+(?:already\s+|earlier\s+)?(?:answered|replied|explained|pointed\s+out)\s+that\b/i,
];

const RECALL_STOP_WORDS = new Set(
  "a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those they them their there here you your we our i me my he she his her not no so do does did have has had can could would should will just than then into about over more most some any all each very also what which who how why when where ago minute asked ask said say earlier before".split(" "),
);

const clipShort = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
};
const normCompare = (text: string): string => text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const stemRecallToken = (raw: string): string => {
  const w = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  return w.length <= 4 ? w : w.replace(/(?:ings|ing|ions|ion|ments|ment|ness|ties|ity|ers|ies|ed|es|s)$/, "") || w;
};

function recallTokens(text: string, minLen = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (part.length < minLen || RECALL_STOP_WORDS.has(part)) continue;
    const stem = stemRecallToken(part);
    if (stem.length < 3 || RECALL_STOP_WORDS.has(stem) || seen.has(stem)) continue;
    seen.add(stem);
    out.push(stem);
  }
  return out;
}

function sharesRecallTokens(reply: string, reference: string): boolean {
  let refToks = recallTokens(reference, 4);
  if (!refToks.length) refToks = recallTokens(reference, 3);
  if (!refToks.length) {
    const normRef = normCompare(reference);
    return normRef.length < 3 || normCompare(reply).includes(normRef);
  }
  const replyLower = reply.toLowerCase();
  const replyToks = new Set(recallTokens(reply, 3));
  return refToks.some((tok) => replyToks.has(tok) || replyLower.includes(tok));
}

export function hasFlagNarrationOrThirdPerson(text: string, opts?: { isRecall?: boolean }): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return false;
  if (ALWAYS_NARRATION_PATTERNS.some((re) => re.test(clean))) return true;
  return !opts?.isRecall && NON_RECALL_NARRATION_PATTERNS.some((re) => re.test(clean));
}

export function classifyFlagRecallAsk(message: string): FlagRecallType | null {
  const clean = message.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (/\b(?:why\s+did\s+i\s+say|what\s+did\s+i\s+say\s+about|what\s+did\s+i\s+share|why\s+do\s+i\s+care)\b/i.test(clean)) {
    return "reason_care";
  }
  if (
    /\b(?:what\s+did\s+i\s+(?:just\s+)?(?:ask|tell\s+you)|what\s+did\s+i\s+just\s+say|what\s+did\s+i\s+say\s+(?:a\s+minute\s+ago|earlier|before|just\s+now|last)|what\s+was\s+my\s+(?:last|previous|recent)\s+(?:question|message|ask)|(?:do\s+you\s+)?remember\s+what\s+i\s+(?:just\s+)?(?:said|told(?:\s+you)?|asked(?:\s+you)?|mentioned|shared)|what\s+i\s+just\s+(?:said|told(?:\s+you)?|asked(?:\s+you)?|mentioned|shared)|my\s+(?:last|previous|earlier|recent)\s+(?:point|comment|note|reason|question|message|ask))\b/i.test(clean)
  ) {
    return "previous_turn";
  }
  return null;
}

export function buildFlagRecallContext(
  allTurns: readonly { id?: string; who: "student" | "pau"; text: string; flagId?: string | null }[],
  currentMessage: string,
  activeFlagId?: string | null,
  opts?: { excludeTurnIds?: readonly string[] },
): FlagRecallContext {
  const currNorm = normCompare(currentMessage);
  const flagKey = activeFlagId?.trim() || null;
  const excludedList = (opts?.excludeTurnIds ?? []).map((id) => id.trim()).filter(Boolean);
  const excludedIds = excludedList.length > 0 ? new Set(excludedList) : null;
  const priorStudent = allTurns.filter((t) => {
    if (t.who !== "student" || t.text.trim().length === 0) return false;
    if (excludedIds) return !t.id || !excludedIds.has(t.id);
    return normCompare(t.text) !== currNorm;
  });
  const sameFlagTurns = flagKey ? priorStudent.filter((t) => t.flagId === flagKey) : [];
  const sameFlagPreviousStudentTurn = sameFlagTurns.length ? sameFlagTurns[sameFlagTurns.length - 1]!.text.trim() : null;
  const anyPreviousStudentTurn = priorStudent.length ? priorStudent[priorStudent.length - 1]!.text.trim() : null;
  const previousStudentTurn = sameFlagPreviousStudentTurn ?? anyPreviousStudentTurn;
  const personalStmts: string[] = [];
  const otherStmts: string[] = [];
  const seen = new Set<string>();
  for (let i = priorStudent.length - 1; i >= 0; i -= 1) {
    const text = priorStudent[i]!.text.trim();
    const key = normCompare(text);
    if (!key || seen.has(key) || text.length < 12 || text.endsWith("?")) continue;
    if (FLAG_WHOLE_PROSE_WRITE.test(text) || isFlagCoachingAsk(text) || classifyFlagRecallAsk(text) !== null) continue;
    if (/^(?:ok|okay|thanks|thank you|got it|yes|no|sure|sounds good)\b/i.test(text)) continue;
    seen.add(key);
    (PERSONAL_REFLECTIVE_RE.test(text) ? personalStmts : otherStmts).push(text);
  }
  return { previousStudentTurn, sameFlagPreviousStudentTurn, earlierStudentStatements: [...personalStmts, ...otherStmts].slice(0, 4) };
}

export function hasBadFlagRecallReply(
  reply: string,
  opts: { currentMessage: string; recallType: FlagRecallType; previousStudentTurn: string | null; sameFlagPreviousStudentTurn?: string | null; earlierStudentStatements: readonly string[] },
): boolean {
  const normReply = normCompare(reply);
  if (!normReply) return true;
  const normCurr = normCompare(opts.currentMessage);
  if (normCurr.length >= 12 && normReply.includes(normCurr)) return true;
  if (opts.recallType === "previous_turn") {
    if (!opts.previousStudentTurn) return false;
    return !sharesRecallTokens(reply, opts.previousStudentTurn) && !(opts.sameFlagPreviousStudentTurn ? sharesRecallTokens(reply, opts.sameFlagPreviousStudentTurn) : false);
  }
  return opts.earlierStudentStatements.length > 0 && !opts.earlierStudentStatements.some((stmt) => sharesRecallTokens(reply, stmt));
}

export function buildFlagRecallFallback(opts: { recallType: FlagRecallType; previousStudentTurn: string | null; earlierStudentStatements: readonly string[]; flaggedSentence: string }): string {
  const flagged = clipShort(opts.flaggedSentence, 100);
  if (opts.recallType === "previous_turn") {
    const prev = opts.previousStudentTurn?.trim() ?? "";
    if (!prev) return humanizeFlagLabels(`I do not see an earlier question from you here yet. Looking at "${flagged}", what part do you want me to help you work on first in your own words?`);
    return humanizeFlagLabels(
      prev.endsWith("?")
        ? `You asked me: "${prev}" Now that we are looking at "${flagged}", what part do you want me to help you tighten in your own words?`
        : `You told me: "${prev}" Now that we are looking at "${flagged}", what part do you want me to help you connect in your own words?`,
    );
  }
  const stmt = opts.earlierStudentStatements[0]?.trim() ?? "";
  return humanizeFlagLabels(
    stmt
      ? `You told me: "${stmt}" I want to keep that perspective front and center as you revise "${flagged}"—how do you want to bring it into your own wording?`
      : `I do not see an earlier personal note from you here yet. Looking at "${flagged}", what makes this point matter to you in your own words?`,
  );
}

const ALL_BRIDGE_FAMILIES = [
  "addition",
  "contrast",
  "cause and effect",
  "example",
  "sequence",
  "concession",
] as const;

type BridgeFamily = (typeof ALL_BRIDGE_FAMILIES)[number];

function pairHash(a: string, b: string): number {
  const combined = `${a.trim().toLowerCase()}|${b.trim().toLowerCase()}`;
  let h = 0;
  for (let pos = 0; pos < combined.length; pos += 1) {
    h = (h * 31 + combined.charCodeAt(pos)) >>> 0;
  }
  return h;
}

function joinFamilyList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

export function selectBridgeFamilies(prevLine: string, currLine: string): BridgeFamily[] {
  const prev = prevLine.toLowerCase();
  const curr = currLine.toLowerCase();
  const pair = `${prev} ${curr}`;
  const scores: Record<BridgeFamily, number> = {
    addition: 0,
    contrast: 0,
    "cause and effect": 0,
    example: 0,
    sequence: 0,
    concession: 0,
  };

  if (/\b(?:fell|drop(?:ped)?|rose|increas|reduc|lower|sav(?:e|ed|ings)|led|caus|result|impact|effect|improv|cut|fewer|more|less|rate|burnout|output|turnover|\d+%)\b/.test(pair)) {
    scores["cause and effect"] += 4;
  }
  if (
    (/\b(?:require|must|rule|limit|risk|cost|strict|mandat)\b/.test(prev) &&
      /\b(?:can|may|leave|withdraw|opt|free|any point|voluntary|right|stop|refuse|except)\b/.test(curr)) ||
    /\b(?:risk|cost|limit|burden|problem|concern|challenge|debate|oppos|differ|leave|withdraw)\b/.test(curr)
  ) {
    scores.contrast += 4;
    scores.concession += 3;
  }
  if (/\b(?:before|after|during|once|later|early|phase|stage|step|start|finish|quarter|winter|summer|spring|month|week|year|20\d\d|19\d\d)\b/.test(pair)) {
    scores.sequence += 3;
  }
  if (/\b(?:study|survey|report|trial|hospital|clinic|school|worker|team|patient|manager|data|\d+)\b/.test(curr)) {
    scores.example += 2;
  }
  if (/\b(?:explain|protect|support|benefit|standard|policy|safety|trust|clear|help)\b/.test(pair)) {
    scores.addition += 2;
  }

  const seed = pairHash(prevLine, currLine);
  const ranked = ALL_BRIDGE_FAMILIES.map((family, slot) => ({
    family,
    score: scores[family],
    tie: (slot + seed) % ALL_BRIDGE_FAMILIES.length,
  })).sort((a, b) => (b.score !== a.score ? b.score - a.score : a.tie - b.tie));

  const count = ranked[2] && ranked[2].score >= 2 ? 3 : 2;
  return ranked.slice(0, count).map((item) => item.family);
}

function buildBridgeTemplate(prevLine: string, currLine: string, skipCue: string): string {
  const focus = selectBridgeFamilies(prevLine, currLine);
  const rest = ALL_BRIDGE_FAMILIES.filter((fam) => !focus.includes(fam));
  const focusText = joinFamilyList(focus);
  const restText = joinFamilyList(rest);
  const variant = pairHash(prevLine, currLine) % 3;
  const prevClip = prevLine ? clipShort(prevLine, 90) : "";
  const currClip = currLine ? clipShort(currLine, 90) : "";

  if (prevClip && currClip) {
    if (variant === 0) {
      return `I see a shift from "${prevClip}" to "${currClip}"—start by testing ${focusText} (or check ${restText} if another move fits better). I will not hand over a word to paste in; test a choice of your own between these two lines and read both aloud together so you can hear the link. Between ${focusText}, which relationship best matches how your second line responds to the first?${skipCue}`;
    }
    if (variant === 1) {
      return `Looking at how "${prevClip}" moves into "${currClip}", I would weigh ${focusText} first, alongside the broader set of ${restText}. I keep the wording yours rather than handing over a word; drop your own choice between the two sentences and read both aloud together. When you hear both lines together, which relationship fits what you want your reader to hear?${skipCue}`;
    }
    return `I want you to compare "${prevClip}" with "${currClip}" and decide whether ${focusText} fits best—or whether ${restText} captures the turn. I will not supply a word to drop in; place one of your own between those sentences and read them aloud together to test the rhythm. Which relationship links the idea in your first sentence to the point in your second?${skipCue}`;
  }

  const singleLead = currClip
    ? `I want you to look at how "${currClip}" connects to the line beside it—weigh ${focusText} first, alongside ${restText}.`
    : `I want you to look at how your two sentences connect—weigh ${focusText} first, alongside ${restText}.`;
  return `${singleLead} I will not hand over a word to paste in; place a choice of your own between those two sentences and read both aloud together to hear whether the link fits what you mean. Which relationship links these two sentences?${skipCue}`;
}

export function buildFlagRegenSuffix(opts: {
  scrubberTrip: boolean;
  narrationTrip: boolean;
  recallTrip: boolean;
  recallType: FlagRecallType | null;
  previousStudentTurn: string | null;
  flaggedSentence: string;
  studentQuestion?: string;
}): string {
  const askCue = opts.studentQuestion?.trim()
    ? ` Answer student_question directly ("${clipShort(opts.studentQuestion, 100)}") rather than repeating a generic flag summary.`
    : "";
  const parts = [`Correction for retry: speak directly to the student in first person ("I" and "you"); never refer to yourself in third person, never mention a log or memory, and anchor strictly to flagged_sentence ("${clipShort(opts.flaggedSentence, 100)}").${askCue}`];
  if (opts.scrubberTrip) parts.push("Your draft supplied a specific connector or starter word. Do NOT give, quote, or list any connector word, transition word, phrase, or starter; choose only the 2-3 best-fitting relationship families for sentence_before and flagged_sentence from the pool (addition, contrast, cause and effect, example, sequence, concession) instead of listing all six mechanically, vary your opening and closing question for that pair, tell them to try their own word between sentence_before and flagged_sentence and read both aloud together, and ask one question about which relationship links the two sentences.");
  if (opts.narrationTrip) parts.push("Your draft narrated past exchanges or restated the student's question instead of coaching directly. Drop all recap or restatement and answer the student directly in first person.");
  if (opts.recallTrip) {
    parts.push(
      opts.recallType === "previous_turn" && opts.previousStudentTurn
        ? `Your draft echoed the current question or missed the prior turn. Answer directly in first person with previous_student_turn ("${clipShort(opts.previousStudentTurn, 140)}") without repeating student_question, then tie one brief question to flagged_sentence.`
        : "Your draft echoed the current question or missed what the student shared earlier. Answer directly in first person using earlier_student_statements without repeating student_question, then tie one brief question to flagged_sentence.",
    );
  }
  return parts.join(" ");
}

function rewriteDeclineTeachingPair(flagType: string): { lesson: string; question: string } {
  if (flagType === "citation_count") {
    return {
      lesson:
        "I notice this section leans on fewer named sources than the assignment asks for. Pointing a reader to another source you already read, in your own words, is what spreads that support across the paper.",
      question: "Which claim in this section can you tie to another source from your notes?",
    };
  }
  if (flagType === "citation_claim") {
    return {
      lesson:
        "I notice you are stating a specific point that a reader will want to check. Saying where it comes from, in your own words, is what makes a claim like this trustworthy.",
      question: "Which source from your notes backs up this point?",
    };
  }
  if (flagType === "thesis_support") {
    return {
      lesson:
        "I notice the reader cannot quite see yet how this detail helps your main claim. When you spell out that link yourself, the detail starts pulling its weight.",
      question: "How does this detail strengthen your main argument?",
    };
  }
  if (flagType === "transition") {
    return {
      lesson:
        "I notice the jump from the line before this one feels sudden. A clear signal of how the two thoughts relate lets the reader follow you without guessing.",
      question: "What relationship links the previous sentence to this one?",
    };
  }
  if (flagType === "repeated_idea") {
    return {
      lesson:
        "I notice this line covers ground an earlier sentence already covered. Each sentence earns its spot when it adds something new or sharpens the point.",
      question: "What new detail or sharper angle do you want this sentence to carry?",
    };
  }
  if (flagType === "choppy_order") {
    return {
      lesson:
        "I notice the steps here arrive a little out of order. Putting the pieces in the order a reader needs them makes your reasoning easy to follow.",
      question: "Which piece of this thought should come first so the flow reads smoothly?",
    };
  }
  if (flagType === "logic_fit") {
    return {
      lesson:
        "I notice there is a step missing between your evidence and this conclusion. Once you name that step yourself, the reader can see why the point holds.",
      question: "What step in your reasoning links your evidence to this claim?",
    };
  }
  if (flagType === "intro_conclusion") {
    return {
      lesson:
        "I notice your opening and your closing are not quite making the same promise yet. When the two ends match, the whole paper feels finished.",
      question: "How can you bring this sentence closer to what you set up at the other end of your paper?",
    };
  }
  return {
    lesson:
      "I notice this spot could land more clearly for a reader. Working on one small part at a time keeps the revision manageable and keeps the voice yours.",
    question: "Which part of this sentence do you want to adjust first in your own words?",
  };
}

function flagFollowUpQuestion(flagType: string): string {
  return rewriteDeclineTeachingPair(flagType).question;
}

function splitFlagSentences(text: string): string[] {
  return (text.match(/[^.?!]+(?:[.?!]+["”’)]*|$)/g) ?? [text]).map((part) => part.trim()).filter(Boolean);
}

/**
 * Every flag Ask reply ends with one question back to the student (teach, then ask).
 * A reply with no question gets the flag type's follow-up question; a reply whose last
 * question sits mid-reply has that question moved to the end.
 */
export const FLAG_RECALL_FOLLOW_UP = "How do you want to carry that into this sentence in your own words?";

export function endFlagReplyWithQuestion(paras: readonly string[], flagType: string, followUp?: string): string[] {
  const out = paras.map((p) => p.trim()).filter(Boolean);
  if (!out.length) return out;
  const lastPos = out.length - 1;
  if (/\?["”’)]*$/.test(out[lastPos]!)) return out;
  for (let p = lastPos; p >= 0; p -= 1) {
    const parts = splitFlagSentences(out[p]!);
    for (let s = parts.length - 1; s >= 0; s -= 1) {
      if (!parts[s]!.includes("?")) continue;
      const question = parts[s]!;
      parts.splice(s, 1);
      out[p] = parts.join(" ").trim();
      const kept = out.filter(Boolean);
      if (!kept.length) return [question];
      kept[kept.length - 1] = `${kept[kept.length - 1]} ${question}`;
      return kept;
    }
  }
  out[lastPos] = `${out[lastPos]} ${followUp ?? flagFollowUpQuestion(flagType)}`;
  return out;
}

export function buildFlagRewriteDeclineReply(flag: FlagExplainInput): string {
  const rawCurr = (flag.context?.current ?? flag.current ?? "").replace(/["“”]/g, "").replace(/\?/g, "").trim();
  const currClip = rawCurr ? clipShort(rawCurr, 110).replace(/[.!?]+$/, "") : "";
  const { lesson, question } = rewriteDeclineTeachingPair(flag.type);
  const decline = "I won't rewrite this sentence for you because every sentence in your paper needs to stay yours.";
  const teach = currClip ? `Reading your sentence (${currClip}), ${lesson}` : lesson;
  return humanizeFlagLabels(`${decline} ${teach} ${question}`);
}

export function explainFlag(flag: FlagExplainInput, question?: string): string {
  return endFlagReplyWithQuestion([explainFlagBody(flag, question)], flag.type).join(" ");
}

function explainFlagBody(flag: FlagExplainInput, question?: string): string {
  const reason = humanizeFlagLabels(flag.reason.trim().replace(/[.!?]+$/, ""));
  const note = humanizeFlagLabels((flag.structureNote ?? flag.suggestion ?? "").trim().replace(/[.!?]+$/, ""));
  const asksSkip = Boolean(question && /\bskip\b/i.test(question));
  const skipCue = asksSkip ? " You can choose Skip if you want to leave this sentence as written." : "";
  const extra = note && note.toLowerCase() !== reason.toLowerCase() ? ` ${note}.` : "";
  const prevLine = (flag.context?.prev ?? flag.prev ?? "").trim();
  const currLine = (flag.context?.current ?? flag.current ?? "").trim();

  if (question && isFlagRewriteAsk(question)) {
    return buildFlagRewriteDeclineReply(flag);
  }

  if (question && isFlagWordOrStarterAsk(question)) {
    return humanizeFlagLabels(buildBridgeTemplate(prevLine, currLine, skipCue));
  }

  const isPersonal = Boolean(question && !question.trim().endsWith("?") && PERSONAL_REFLECTIVE_RE.test(question));
  if (isPersonal) {
    if (currLine) {
      return humanizeFlagLabels(
        `I hear why this matters to you, and I noted it here (nothing from this box is saved as a sentence). Looking at "${clipShort(currLine, 100)}" (${reason}), how do you want to connect that perspective to your own wording here?${skipCue}`,
      );
    }
    return humanizeFlagLabels(
      `I hear why this matters to you, and I noted it here (nothing from this box is saved as a sentence). For this flagged spot: ${reason}.${extra} How do you want to reflect that perspective in your own wording?${skipCue}`,
    );
  }

  if (question && isFlagExplainAsk(question)) {
    const lineRef = currLine ? ` Look at "${clipShort(currLine, 160)}" in your draft.` : "";
    return humanizeFlagLabels(
      `${reason}.${lineRef}${extra}${skipCue} Which part of this sentence do you want to adjust in your own words?`,
    );
  }

  if (question?.trim()) {
    const lineRef = currLine ? ` for "${clipShort(currLine, 120)}"` : "";
    if (asksSkip) {
      return humanizeFlagLabels(
        `You can choose Skip if you want to leave this sentence as written. This flag notes: ${reason}.${extra} Do you want to skip this spot or adjust it in your own words?`,
      );
    }
    if (FLAG_SOURCE_QUESTION_RE.test(question)) {
      return humanizeFlagLabels(
        `A credible scholarly or official source (such as a peer-reviewed study, textbook, or agency report) works well${lineRef}. This flag notes: ${reason}.${extra} Which source from your notes best backs up this claim?`,
      );
    }
    if (FLAG_STRUCTURE_QUESTION_RE.test(question)) {
      return humanizeFlagLabels(
        `Splitting or trimming a crowded line can make each point clearer, as long as one clear idea stays in each sentence${lineRef}. This flag notes: ${reason}.${extra} Which part feels cleanest to separate or tighten first?`,
      );
    }
    if (FLAG_THESIS_QUESTION_RE.test(question)) {
      return humanizeFlagLabels(
        `Each body sentence works best when the reader can see how it supports your main claim${lineRef}. This flag notes: ${reason}.${extra} How does this point tie back to your thesis in your own words?`,
      );
    }
    if (FLAG_CLARITY_QUESTION_RE.test(question)) {
      return humanizeFlagLabels(
        `Plain, direct phrasing usually makes your claim easiest for a reader to follow${lineRef}. This flag notes: ${reason}.${extra} Which phrase feels least clear to you right now?`,
      );
    }
  }

  if (flag.type === "citation_count") {
    return humanizeFlagLabels(
      `This flag is about source coverage: ${reason}.${extra} Check which claim in your draft could point to another required or scholarly source in your own words.${skipCue}`,
    );
  }
  if (flag.type === "citation_claim") {
    return humanizeFlagLabels(
      `This flag points to a specific claim that needs backing: ${reason}.${extra} Name the source or study that supports this sentence in your own words.${skipCue}`,
    );
  }
  if (flag.type === "thesis_support") {
    return humanizeFlagLabels(
      `This flag checks how this sentence backs up your main claim: ${reason}.${extra} Look at how this detail supports your paper's central point, then revise in your own words.${skipCue}`,
    );
  }
  if (flag.type === "transition") {
    const prevLine = flag.context?.prev ?? flag.prev ?? "";
    const nextLine = flag.context?.next ?? flag.next ?? "";
    const neighbor = prevLine.trim()
      ? " Look at the sentence right before this one and signal how the two ideas connect."
      : nextLine.trim()
        ? " Look at the sentence right after this one and signal how the two ideas connect."
        : "";
    return humanizeFlagLabels(
      `This flag is about the bridge into this sentence: ${reason}.${extra}${neighbor} Revise the connection in your own words.${skipCue}`,
    );
  }
  if (flag.type === "repeated_idea") {
    return humanizeFlagLabels(
      `This flag notes an idea that overlaps with an earlier line: ${reason}.${extra} Decide whether to add a fresh detail here or tighten it in your own words.${skipCue}`,
    );
  }
  if (flag.type === "choppy_order") {
    return humanizeFlagLabels(
      `This flag is about sentence order and flow with the surrounding lines: ${reason}.${extra} Rework the order or phrasing in your own words so the steps read smoothly.${skipCue}`,
    );
  }
  if (flag.type === "logic_fit") {
    return humanizeFlagLabels(
      `This flag checks the reasoning step in this sentence: ${reason}.${extra} Clarify how your evidence leads to this point in your own words.${skipCue}`,
    );
  }
  if (flag.type === "intro_conclusion") {
    return humanizeFlagLabels(
      `This flag compares what your opening promises with how your closing wraps up: ${reason}.${extra} Adjust the sentence in your own words so both ends match.${skipCue}`,
    );
  }
  return humanizeFlagLabels(
    `This flag is about the highlighted sentence: ${reason}.${extra} Update it in your own words when you are ready.${skipCue}`,
  );
}
