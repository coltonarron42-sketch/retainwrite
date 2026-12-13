// A visible log of the conversation with Pau. Voice turns and her replies
// stay on the paper. Paste only inserts words the student spoke and confirmed.

import { LOGIC_ALERT_LABEL, LOGIC_MODERATE_TITLE, LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";

const SHORT_YES =
  /^(?:y(?:es|ep|eah|up|a)?|sure|ok(?:ay)?|k|alright|correct|right|perfect|great|awesome|cool|exactly|definitely|ready|looks? (?:good|great|right|correct|fine|perfect)(?: to me)?|all good|all correct|that'?s (?:right|correct|it|perfect)|you got it|nailed it|good to go|sounds (?:good|great|right)|let'?s (?:go|do (?:it|this)|get rolling|roll|start)|i'?m ready|lock it in|check it|go ahead|do it)[.!\s]*$/i;

function isQuickConfirm(text: string): boolean {
  return SHORT_YES.test(text.trim());
}

function isPlainYes(text: string): boolean {
  return SHORT_YES.test(text.trim());
}

export type ChatWho = "pau" | "you";

export type ChatLogEntry = {
  id: string;
  who: ChatWho;
  text: string;
  /** Section this line belongs to. Assignment lines have none. */
  sectionKey?: string | null;
};

export type PasteField = "assignment" | "section" | "stance";

export type PasteOffer = {
  field: PasteField;
  /** The student's own words, never Pau's. */
  text: string;
  /** The read-back message this button stays on. */
  messageId: string;
  /** The section the read-back was for. Null for the assignment. */
  sectionKey: string | null;
};

export const CHAT_LOG_KEY = "chat_log";

const READ_BACK =
  /looks good|look right|sound right|did i (?:get|hear)|is that (?:it|right)|that what you|read(?:ing)? (?:that|it|this) back|if anything'?s off|here'?s what it'?s asking|in plain words|does the rest look|read-?back|your note:|comfortable moving forward|want to go with it for now/i;
const LOCK_ASK = /\b(?:want to lock|lock it in)\b/i;
const STAGE2_PASTE_READBACK =
  /^Your note:|(?:so you said|reading that back|does that look right|did i (?:get|hear)|look right)\b/i;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function chatEntry(who: ChatWho, text: string, id?: string, sectionKey?: string | null): ChatLogEntry | null {
  const line = clean(text);
  if (!line) return null;
  return { id: id ?? `${who}:${line.slice(0, 80)}`, who, text: line, sectionKey: sectionKey ?? null };
}

function lineKey(who: string, sectionKey: string | null | undefined, text: string): string {
  return `${who}|${sectionKey ?? ""}|${text.toLowerCase()}`;
}

/** A transcript line is its own turn. A live echo (now:/aside:) is the same turn said again. */
function isTranscriptTurn(id: string): boolean {
  return id.startsWith("t:");
}

/**
 * Saved lines first. A Pau ask said again in a later turn stays.
 * The same Pau message passed twice in one turn (transcript plus the live echo) is one line.
 * A later student turn that repeats the same words stays.
 */
export function mergeChatLog(saved: ChatLogEntry[], live: ChatLogEntry[]): ChatLogEntry[] {
  const out = saved.map((entry) => ({ ...entry, text: clean(entry.text) })).filter((entry) => entry.text);
  const pauSeen = new Set(out.filter((entry) => entry.who === "pau").map((entry) => lineKey(entry.who, entry.sectionKey, entry.text)));
  const pauIds = new Set(out.filter((entry) => entry.who === "pau").map((entry) => entry.id));
  const youKept = new Map<string, number>();
  for (const entry of out) {
    if (entry.who !== "you") continue;
    const key = lineKey(entry.who, entry.sectionKey, entry.text);
    youKept.set(key, (youKept.get(key) ?? 0) + 1);
  }
  const youSeen = new Map<string, number>();
  for (const entry of live) {
    const text = clean(entry.text);
    if (!text) continue;
    const key = lineKey(entry.who, entry.sectionKey, text);
    if (entry.who === "pau") {
      const turnLine = isTranscriptTurn(entry.id);
      if (pauIds.has(entry.id) || (!turnLine && pauSeen.has(key))) {
        if (entry.sectionKey) {
          const prior = out.find((row) => row.who === "pau" && (row.id === entry.id || lineKey(row.who, row.sectionKey, row.text) === key));
          if (prior && !prior.sectionKey) prior.sectionKey = entry.sectionKey;
        }
        continue;
      }
      pauIds.add(entry.id);
      pauSeen.add(key);
      out.push({ ...entry, text, sectionKey: entry.sectionKey ?? null });
      continue;
    }
    const seen = (youSeen.get(key) ?? 0) + 1;
    youSeen.set(key, seen);
    if (seen <= (youKept.get(key) ?? 0)) {
      if (entry.sectionKey) {
        let match = 0;
        const prior = out.find((row) => {
          if (lineKey(row.who, row.sectionKey, row.text) !== key) return false;
          match += 1;
          return match === seen;
        });
        if (prior && !prior.sectionKey) prior.sectionKey = entry.sectionKey;
      }
      continue;
    }
    out.push({ ...entry, text, sectionKey: entry.sectionKey ?? null });
  }
  return out;
}

export function serializeChatLog(entries: ChatLogEntry[]): string {
  return JSON.stringify(
    entries.slice(-300).map((entry) => ({
      id: entry.id,
      who: entry.who,
      text: entry.text.slice(0, 2000),
      sectionKey: entry.sectionKey ?? null,
    })),
  );
}

export function parseChatLog(raw: string | null | undefined): ChatLogEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item, index) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { id?: unknown; who?: unknown; text?: unknown; sectionKey?: unknown };
      if (row.who !== "pau" && row.who !== "you") return [];
      const entry = chatEntry(
        row.who,
        String(row.text ?? ""),
        typeof row.id === "string" ? row.id : `saved:${index}`,
        typeof row.sectionKey === "string" ? row.sectionKey : null,
      );
      return entry ? [entry] : [];
    });
  } catch {
    return [];
  }
}

export function entriesFromTranscript(lines: { who: string; text: string; k?: string; id?: string }[]): ChatLogEntry[] {
  return lines.flatMap((line, index) => {
    const key = line.k ?? null;
    const id = line.id ?? (line.who === "pick" ? `t:${key ?? "x"}:${index}:lock` : `t:${key ?? "x"}:${index}`);
    if (line.who === "pick" && /\block it in\b/i.test(line.text)) {
      const picked = chatEntry("you", line.text, line.id ?? `t:${key ?? "x"}:${index}:lock`, key);
      return picked ? [picked] : [];
    }
    if (line.who !== "pau" && line.who !== "you") return [];
    const entry = chatEntry(line.who, line.text, id, key);
    return entry ? [entry] : [];
  });
}

function isConfirmReply(entry: ChatLogEntry): boolean {
  return isQuickConfirm(entry.text) || isPlainYes(entry.text) || /\block it in\b/i.test(entry.text);
}

export function isReadBackLine(text: string): boolean {
  if (LOCK_ASK.test(text) && !READ_BACK.test(text)) return false;
  return READ_BACK.test(text);
}

/** Stage 2 pastes only follow a real note read-back, not a lock or forward question alone. */
export function isPasteReadBack(text: string, stage: 1 | 2): boolean {
  if (LOCK_ASK.test(text) && !READ_BACK.test(text)) return false;
  if (stage === 2) return STAGE2_PASTE_READBACK.test(text);
  return READ_BACK.test(text);
}

function fieldFor(pauText: string, stage: 1 | 2): PasteField {
  if (stage === 1 && /\b(assignment|prompt|summary|read-?back|sheet|plain words|what it'?s asking)\b/i.test(pauText)) return "assignment";
  if (stage === 2) return "section";
  return "stance";
}

/** The Stage 1 thread: the assignment they typed, the read-back, and voice or later lines. */
export function stage1Log(input: {
  assignment?: string | null;
  turns: { role: string; text?: string; paras?: string[] }[];
  extra?: ChatLogEntry[];
}): ChatLogEntry[] {
  const assignmentText = clean(input.assignment ?? "");
  const seen = new Set<string>();
  const rows: ChatLogEntry[] = [];
  const push = (entry: ChatLogEntry | null) => {
    if (!entry) return;
    const key = `${entry.who}|${entry.text.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(entry);
  };
  if (assignmentText) push(chatEntry("you", assignmentText, "assignment"));
  const extras = input.extra ?? [];
  const youKept = extras.filter((entry) => entry.who === "you" && !isQuickConfirm(entry.text));
  // A later chat line stays after the read-back. Only the assignment itself leads it.
  const early = assignmentText
    ? youKept.filter((entry) => clean(entry.text).toLowerCase() === assignmentText.toLowerCase())
    : youKept.slice(0, 1);
  const deferred = assignmentText
    ? youKept.filter((entry) => clean(entry.text).toLowerCase() !== assignmentText.toLowerCase())
    : youKept.slice(1);
  for (const entry of early) push(entry);
  input.turns.forEach((turn, index) => {
    if (turn.role === "student" || turn.role === "you") push(chatEntry("you", turn.text ?? "", `c:${index}`));
    else if (turn.role === "pau") push(chatEntry("pau", (turn.paras ?? []).join(" "), `c:${index}`));
  });
  const later = [...extras.filter((entry) => entry.who !== "you" || isQuickConfirm(entry.text)), ...deferred];
  return mergeChatLog(rows, later);
}

/**
 * The read-back still leads the thread when the brief arrives after the student
 * has already said "looks good". A second copy is not added.
 */
export function withReadBackTurn<T extends { role: string; paras?: string[]; text?: string }>(turns: T[], paras: string[]): T[] {
  const text = clean(paras.join(" "));
  if (!text) return turns;
  if (turns.some((turn) => turn.role === "pau" && isReadBackLine((turn.paras ?? []).join(" ")))) return turns;
  return [{ role: "pau", paras } as T, ...turns];
}

/** The saved Stage 2 log: transcript, logic cards, and an aside that must survive a reload. */
export function persistedCoachingLog(input: {
  earlier?: ChatLogEntry[];
  transcript?: { who: string; text: string; k?: string }[];
  asideParas?: string[] | null;
  asideSectionKey?: string | null;
  cards?: { sectionKey: string; text: string; anchorId?: string | null }[];
}): ChatLogEntry[] {
  const transcriptEntries = entriesFromTranscript(input.transcript ?? []);
  const aside = (input.asideParas ?? []).flatMap((text, index) => {
    const entry = chatEntry("pau", text, `aside:${input.asideSectionKey ?? "x"}:${index}`, input.asideSectionKey ?? null);
    if (!entry) return [];
    const already = transcriptEntries.some(
      (row) => row.who === entry.who && row.text.toLowerCase() === entry.text.toLowerCase() && (row.sectionKey ?? null) === (entry.sectionKey ?? null),
    );
    return already ? [] : [entry];
  });
  return settleLogicCards(
    mergeChatLog(input.earlier ?? [], [...transcriptEntries, ...aside]),
    input.cards ?? [],
  );
}

/** One line for a logic card: the words on the card, not the pressure-test opener. */
export function logicCardText(result: { tier?: string | null; reason?: string | null } | null | undefined): string | null {
  const tier = result?.tier;
  const reason = clean(result?.reason ?? "");
  if (tier === "strong") return [`${LOGIC_ALERT_LABEL}: ${LOGIC_STRONG_HEADLINE}`, LOGIC_STRONG_DETAIL, reason].filter(Boolean).join(" ");
  if (tier === "moderate") return [LOGIC_MODERATE_TITLE, reason].filter(Boolean).join(" ");
  return null;
}

/** A logic card's own words, so the thread shows the card and not only the resume line. */
export type LogicAlert = { text: string; anchorId: string };

/** The first strong alert keeps its anchor. A later check does not move it. */
export function stampLogicAlert(
  existing: LogicAlert | null | undefined,
  logic: { tier?: string | null; reason?: string | null } | null | undefined,
  anchorId: string | null,
): LogicAlert | null {
  if (existing?.text && existing.anchorId) return existing;
  if (logic?.tier !== "strong" || !anchorId) return existing ?? null;
  const text = logicCardText(logic);
  if (!text) return existing ?? null;
  return { text, anchorId };
}

/** The latest student line's own id. It does not move when older lines are trimmed. */
export function transcriptAnchorId(lines: { k?: string; who?: string; id?: string }[], sectionKey: string): string | null {
  let id: string | null = null;
  for (const line of lines) {
    if (line.k === sectionKey && line.who === "you" && line.id) id = line.id;
  }
  return id;
}

export function sectionLogicCards(section: {
  key: string;
  logic?: { result?: { tier?: string | null; reason?: string | null } | null } | null;
  logicAlert?: LogicAlert | null;
}): { sectionKey: string; text: string; anchorId?: string | null }[] {
  const cards: { sectionKey: string; text: string; anchorId?: string | null }[] = [];
  if (section.logicAlert?.text) {
    cards.push({ sectionKey: section.key, text: section.logicAlert.text, anchorId: section.logicAlert.anchorId });
  }
  const current = logicCardText(section.logic?.result);
  if (current && current !== section.logicAlert?.text) cards.push({ sectionKey: section.key, text: current });
  return cards;
}

export function logicCardEntry(result: { tier?: string | null; reason?: string | null } | null | undefined, sectionKey?: string | null): ChatLogEntry | null {
  const text = logicCardText(result);
  if (!text || !result?.tier) return null;
  return chatEntry("pau", text, `logic:${sectionKey ?? result.tier}`, sectionKey ?? null);
}

/**
 * Live strong-card paras are three Pau lines: the alert, the detail, and the reason.
 * Each one is a piece of the single saved card. A longer message that only mentions
 * the card is left alone.
 */
function cardPieces(canonical: string): string[] {
  const card = clean(canonical);
  const pieces = [card];
  if (!card.includes(LOGIC_STRONG_DETAIL)) return pieces;
  const [head, tail] = card.split(LOGIC_STRONG_DETAIL);
  if (head?.trim()) pieces.push(clean(head));
  if (tail?.trim()) pieces.push(clean(tail));
  pieces.push(LOGIC_STRONG_DETAIL);
  return pieces;
}

function cardWording(text: string): string {
  return clean(text).replace(/:\s*/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
}

const MODERATE_OPENERS = [
  "a thought before you move on",
  "okay, real talk before you keep going",
  "one thing worth a second look",
  "small thing before you move on",
  "quick thought on this one",
  "worth a look before you lock it",
  "here's a wrinkle",
  "one thing that caught my eye",
];
const WRITER_LINES = [
  "your call. you're the writer.",
  "totally up to you. it's your paper.",
  "you decide. you know this paper better than i do.",
  "your paper, your call.",
  "up to you. i just have opinions.",
  "keep it or change it. either way, it's your call.",
  "you've got the final say here.",
  "your words, your rules.",
];

function isModerateCard(text: string): boolean {
  return text.includes(LOGIC_MODERATE_TITLE) && !text.includes(LOGIC_STRONG_HEADLINE);
}

/** Rotating moderate openers and writer closers are the same card as the canonical line. */
function isModerateVariant(line: string, canonical: string): boolean {
  if (!isModerateCard(canonical)) return false;
  const low = line.toLowerCase();
  if (WRITER_LINES.some((item) => low === item)) return true;
  return MODERATE_OPENERS.some((item) => low.startsWith(item));
}

/** A line belongs to this card only: the same wording, or one piece of this card. A different card does not. */
function isLogicCardPiece(text: string, canonical: string): boolean {
  const line = clean(text);
  const card = clean(canonical);
  if (!line || !card) return false;
  if (line.startsWith("Your note:") || /comfortable moving forward/i.test(line)) return false;
  if (line === card || cardWording(line) === cardWording(card)) return true;
  if (isModerateVariant(line, card)) return true;
  return cardPieces(card).includes(line);
}

function cardIdentity(sectionKey: string, text: string): string {
  return `${sectionKey}|${cardWording(text)}`;
}

/**
 * Each card stays where it first appeared. Fragments of that same card collapse
 * into its own line. A later card never rewrites an earlier one.
 */
function isBackToLine(text: string): boolean {
  return /^back to\b/i.test(clean(text));
}

/** A red card in the log or in the card list. A later moderate card does not clear it. */
function strongCardSections(entries: ChatLogEntry[], cards: { sectionKey: string; text: string }[]): Set<string> {
  const keys = new Set<string>();
  for (const card of cards) {
    if (card.text.includes(LOGIC_STRONG_HEADLINE)) keys.add(card.sectionKey);
  }
  for (const entry of entries) {
    if (entry.sectionKey && entry.text.includes(LOGIC_STRONG_HEADLINE)) keys.add(entry.sectionKey);
  }
  return keys;
}

function placeAnchoredAlerts(
  entries: ChatLogEntry[],
  cards: { sectionKey: string; text: string; anchorId?: string | null }[],
): ChatLogEntry[] {
  let out = entries;
  for (const card of cards) {
    if (!card.anchorId || !card.text.includes(LOGIC_STRONG_HEADLINE)) continue;
    if (!out.some((entry) => entry.id === card.anchorId)) continue;
    const without = out.filter((entry) => !(entry.sectionKey === card.sectionKey && entry.text.includes(LOGIC_STRONG_HEADLINE)));
    const anchorAt = without.findIndex((entry) => entry.id === card.anchorId);
    if (anchorAt < 0) continue;
    const row = chatEntry("pau", card.text, `logic-anchor:${card.sectionKey}`, card.sectionKey);
    if (!row) continue;
    without.splice(anchorAt + 1, 0, row);
    out = without;
  }
  return out;
}

export function settleLogicCards(entries: ChatLogEntry[], cards: { sectionKey: string; text: string; anchorId?: string | null }[]): ChatLogEntry[] {
  const seen = new Set<string>();
  const strongSections = strongCardSections(entries, cards);
  const out: ChatLogEntry[] = [];
  for (const entry of entries) {
    const key = entry.sectionKey ?? "";
    const strongHere = strongSections.has(key);
    if (strongHere && (entry.text.startsWith("Your note:") || /comfortable moving forward/i.test(entry.text))) continue;
    const match = key ? cards.find((card) => card.sectionKey === key && isLogicCardPiece(entry.text, card.text)) : undefined;
    if (match) {
      const id = cardIdentity(key, match.text);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ ...entry, id: `logic:${id.slice(0, 80)}`, text: clean(match.text), sectionKey: key });
      continue;
    }
    out.push(entry);
  }
  for (const card of cards) {
    const id = cardIdentity(card.sectionKey, card.text);
    if (seen.has(id)) continue;
    const row = chatEntry("pau", card.text, `logic:${id.slice(0, 80)}`, card.sectionKey);
    if (!row) continue;
    let at = -1;
    out.forEach((entry, index) => {
      if (entry.sectionKey === card.sectionKey) at = index;
    });
    if (at >= 0) out.splice(at + 1, 0, row);
    else out.push(row);
    seen.add(id);
  }
  return moveBackToBelowCard(placeAnchoredAlerts(out, cards));
}

/** A Back-to line sitting directly above its card moves under the card. Later lines stay put. */
function moveBackToBelowCard(entries: ChatLogEntry[]): ChatLogEntry[] {
  const out = [...entries];
  for (let i = 0; i < out.length - 1; i++) {
    const here = out[i]!;
    const next = out[i + 1]!;
    if (!isBackToLine(here.text) || !next.id.startsWith("logic:")) continue;
    if ((here.sectionKey ?? null) !== (next.sectionKey ?? null)) continue;
    out[i] = next;
    out[i + 1] = here;
  }
  return out;
}

/**
 * After Pau reads something back and the student says yes, the paste is the
 * student's own earlier words. Pau's sentence is never the inserted text.
 */
/** Every confirmed read-back keeps its own paste. A lock question does not. */
export function pasteOffers(entries: ChatLogEntry[], stage: 1 | 2): PasteOffer[] {
  const offers: PasteOffer[] = [];
  for (let i = 0; i < entries.length; i++) {
    const reply = entries[i]!;
    if (reply.who !== "you" || !isConfirmReply(reply)) continue;
    if (stage === 1 && isQuickConfirm(reply.text)) continue;
    let pau: ChatLogEntry | null = null;
    let student: ChatLogEntry | null = null;
    for (let j = i - 1; j >= 0; j--) {
      const line = entries[j]!;
      if (!pau && line.who === "pau" && isPasteReadBack(line.text, stage)) pau = line;
      else if (pau && line.who === "you" && !isConfirmReply(line)) {
        if (stage === 2 && (line.sectionKey ?? null) !== (pau.sectionKey ?? null)) continue;
        if (clean(line.text).split(" ").length < 3) continue;
        student = line;
        break;
      }
    }
    if (!pau || !student) continue;
    if (offers.some((offer) => offer.messageId === pau.id)) continue;
    const assignment = stage === 1 ? entries.find((entry) => entry.id === "assignment" && entry.who === "you") : undefined;
    if (assignment && clean(assignment.text).split(" ").length >= 3) {
      offers.push({ field: "assignment", text: assignment.text, messageId: pau.id, sectionKey: null });
      continue;
    }
    const field = fieldFor(pau.text, stage);
    const sectionKey = field === "section" ? (student.sectionKey ?? pau.sectionKey ?? null) : null;
    if (field === "section" && !sectionKey) continue;
    offers.push({ field, text: student.text, messageId: pau.id, sectionKey });
  }
  return offers;
}

export function confirmedStudentPaste(entries: ChatLogEntry[], stage: 1 | 2): PasteOffer | null {
  return pasteOffers(entries, stage).at(-1) ?? null;
}

/** The student's own note for the confirm that is on screen, before they lock. */
export function sectionConfirmPaste(sectionKey: string, note: string | null | undefined): PasteOffer | null {
  const text = clean(note ?? "");
  if (!sectionKey || text.split(" ").length < 3) return null;
  if (isConfirmReply({ id: "", who: "you", text }) || isReadBackLine(text) || text.startsWith("Your note:")) return null;
  return { field: "section", text, messageId: `confirm:${sectionKey}`, sectionKey };
}

/**
 * What Paste puts in the visible Reply to Pau box.
 * Only the current section's own note. A leftover offer, or Pau's read-back, changes nothing.
 */
export function replyBoxAfterPaste(offer: PasteOffer, currentSectionKey: string | null | undefined): string | null {
  if (offer.field !== "section" || !offer.sectionKey || offer.sectionKey !== currentSectionKey) return null;
  return sectionConfirmPaste(offer.sectionKey, offer.text)?.text ?? null;
}

/** Puts the confirmed words into the field. The result stays editable. Nothing is submitted. */
export function applyPaste(current: string, insert: string): string {
  const next = clean(insert);
  if (!next) return current;
  const base = current.replace(/\s+$/, "");
  if (!base) return next;
  if (base.includes(next)) return base;
  return `${base} ${next}`;
}
