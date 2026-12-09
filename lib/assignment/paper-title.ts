import { derivedPaperTitle } from "@/lib/copy/topic-phrase";

/** Numbered choice lines on an assignment sheet (e.g. "1. Abraham Lincoln's Gettysburg Address (1863)"). */
export function numberedAssignmentOptions(sheetText: string): string[] {
  const text = (sheetText ?? "").replace(/\r\n/g, "\n");
  const lines = text.split(/\n/);
  const out: string[] = [];
  for (const line of lines) {
    const m = line.trim().match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (!m) continue;
    const body = m[2]!.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
    if (body.length >= 8 && body.length <= 160) out.push(body);
  }
  if (out.length) return out;
  const inline = [
    ...text.replace(/\s+/g, " ").matchAll(/\b(\d{1,2})[.)]\s+([^]+?)(?=\s+\d{1,2}[.)]\s+|$)/g),
  ];
  for (const m of inline) {
    const body = m[2]!.replace(/\s+/g, " ").trim().replace(/[.;]+$/, "");
    if (body.length >= 8 && body.length <= 160) out.push(body);
  }
  return out;
}

function optionMatchesTopic(option: string, topic: string): boolean {
  const o = option.toLowerCase();
  const t = topic.replace(/\s+/g, " ").trim().toLowerCase();
  if (!t) return false;
  if (o.includes(t) || t.includes(o)) return true;
  const keys = o.split(/[^a-z0-9]+/).filter((w) => w.length > 4);
  const hits = keys.filter((w) => t.includes(w)).length;
  return hits >= 2;
}

/**
 * When the sheet is a multi-sentence prompt with numbered choices, the paper title
 * should be the chosen option — never the whole prompt.
 */
export function paperTitleFromAssignmentSheet(
  sheetText: string,
  topicOrPrompt: string | null | undefined,
): string {
  const topic = (topicOrPrompt ?? "").replace(/\s+/g, " ").trim();
  const options = numberedAssignmentOptions(sheetText);
  if (options.length === 1) return derivedPaperTitle(options[0]);
  if (options.length > 1 && topic) {
    const pick = options.find((opt) => optionMatchesTopic(opt, topic));
    if (pick) return derivedPaperTitle(pick);
  }
  if (topic.length > 100 && options.length === 1) return derivedPaperTitle(options[0]!);
  return derivedPaperTitle(topic);
}