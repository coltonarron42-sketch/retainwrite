// A visible log of the conversation with Pau. Voice turns and her replies
// stay on the paper. Paste only inserts words the student spoke and confirmed.

import { isQuickConfirm } from "@/lib/stage1/confirm-reply";

export type ChatWho = "pau" | "you";

export type ChatLogEntry = {
  id: string;
  who: ChatWho;
  text: string;
};

export type PasteField = "assignment" | "section" | "stance";

export type PasteOffer = {
  field: PasteField;
  /** The student's own words, never Pau's. */
  text: string;
};

export const CHAT_LOG_KEY = "chat_log";

const CONFIRM_ASK = /looks good|look right|sound right|did i (?:get|hear)|is that (?:it|right)|that what you|read(?:ing)? (?:that|it|this) back/i;

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function chatEntry(who: ChatWho, text: string, id?: string): ChatLogEntry | null {
  const line = clean(text);
  if (!line) return null;
  return { id: id ?? `${who}:${line.slice(0, 80)}`, who, text: line };
}

/** Saved lines first. A live line already saved is not added again. */
export function mergeChatLog(saved: ChatLogEntry[], live: ChatLogEntry[]): ChatLogEntry[] {
  const out = saved.map((entry) => ({ ...entry, text: clean(entry.text) })).filter((entry) => entry.text);
  const seen = new Set(out.map((entry) => `${entry.who}|${entry.text.toLowerCase()}`));
  for (const entry of live) {
    const text = clean(entry.text);
    if (!text) continue;
    const key = `${entry.who}|${text.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...entry, text });
  }
  return out;
}

export function serializeChatLog(entries: ChatLogEntry[]): string {
  return JSON.stringify(entries.slice(-300).map((entry) => ({ id: entry.id, who: entry.who, text: entry.text.slice(0, 2000) })));
}

export function parseChatLog(raw: string | null | undefined): ChatLogEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item, index) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { id?: unknown; who?: unknown; text?: unknown };
      if (row.who !== "pau" && row.who !== "you") return [];
      const entry = chatEntry(row.who, String(row.text ?? ""), typeof row.id === "string" ? row.id : `saved:${index}`);
      return entry ? [entry] : [];
    });
  } catch {
    return [];
  }
}

export function entriesFromTranscript(lines: { who: string; text: string }[]): ChatLogEntry[] {
  return lines.flatMap((line, index) => {
    if (line.who !== "pau" && line.who !== "you") return [];
    const entry = chatEntry(line.who, line.text, `t:${index}`);
    return entry ? [entry] : [];
  });
}

function asksConfirm(text: string): boolean {
  return CONFIRM_ASK.test(text);
}

function fieldFor(pauText: string, stage: 1 | 2): PasteField {
  if (stage === 2) return "section";
  if (/\b(assignment|prompt|summary|read-?back|sheet)\b/i.test(pauText)) return "assignment";
  return "stance";
}

/**
 * After Pau reads something back and the student says yes, the paste is the
 * student's own earlier words. Pau's sentence is never the inserted text.
 */
export function confirmedStudentPaste(entries: ChatLogEntry[], stage: 1 | 2): PasteOffer | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const reply = entries[i]!;
    if (reply.who !== "you" || !isQuickConfirm(reply.text)) continue;
    let pau = "";
    let student = "";
    for (let j = i - 1; j >= 0; j--) {
      const line = entries[j]!;
      if (!pau && line.who === "pau" && asksConfirm(line.text)) pau = line.text;
      else if (pau && line.who === "you" && !isQuickConfirm(line.text) && clean(line.text).split(" ").length >= 3) {
        student = line.text;
        break;
      }
    }
    if (!pau || !student) continue;
    return { field: fieldFor(pau, stage), text: student };
  }
  return null;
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
