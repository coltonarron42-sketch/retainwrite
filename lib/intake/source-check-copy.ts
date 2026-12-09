// SOP: coaching only, never generate submission text

import type { IntakeSourceCheckEntry, IntakeSourceCheckStatus } from "@/lib/intake/source-check-types";

function labelFor(url: string, title: string): string {
  const t = title.trim();
  if (t && t !== url) return t.length > 72 ? `${t.slice(0, 69)}…` : t;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "that link";
  }
}

function lineFor(entry: IntakeSourceCheckEntry): string {
  const label = labelFor(entry.url, entry.cacheTitle);
  if (entry.status === "readable_full") {
    return `I can read **${label}** in full — enough to coach you on what it actually says.`;
  }
  if (entry.status === "abstract_only") {
    return `For **${label}**, I only have a short summary from the page, not the full article. If you can upload the PDF, I can work from the whole thing. You can skip that too — it won't block anything.`;
  }
  return `I couldn't open **${label}** (broken link, paywall, or a page that won't load). If you have the PDF, upload it here. Skipping is fine.`;
}

/** Plain student-facing lines for the intake Pau chat (markdown bold for titles). */
export function intakeSourceCheckParas(entries: IntakeSourceCheckEntry[]): string[] {
  if (!entries.length) return [];
  const full = entries.filter((e) => e.status === "readable_full");
  const partial = entries.filter((e) => e.status === "abstract_only");
  const blocked = entries.filter((e) => e.status === "unreadable");
  const out: string[] = [];
  if (entries.length === 1) {
    out.push(lineFor(entries[0]!));
    return out;
  }
  if (full.length) {
    out.push(
      `I can read these in full: ${full.map((e) => labelFor(e.url, e.cacheTitle)).join(", ")}.`,
    );
  }
  for (const row of partial) out.push(lineFor(row));
  for (const row of blocked) out.push(lineFor(row));
  if (partial.length + blocked.length) {
    out.push("You can upload a PDF for any source I couldn't read fully — or skip and keep going.");
  }
  return out;
}

export function intakeSourceCheckBusyLine(): string {
  return "I'm checking whether I can open your source links…";
}

export function statusNeedsPdf(status: IntakeSourceCheckStatus): boolean {
  return status !== "readable_full";
}