// SOP: coaching only, never generate submission text

import { intakeSourceCheckDisplayLabel } from "@/lib/intake/source-check-label";
import { INTAKE_UPLOAD_SHORT_TEXT_CHARS } from "@/lib/intake/source-check-classify";
import type { IntakeSourceCheckEntry, IntakeSourceCheckStatus } from "@/lib/intake/source-check-types";

function quotedLabel(entry: IntakeSourceCheckEntry): string {
  return `"${intakeSourceCheckDisplayLabel(entry)}"`;
}

function lineFor(entry: IntakeSourceCheckEntry): string {
  const label = quotedLabel(entry);
  if (entry.status === "readable_full") {
    if (entry.via === "upload" && entry.charCount < INTAKE_UPLOAD_SHORT_TEXT_CHARS) {
      return `I read ${label} from your PDF, but the text is very short (${entry.charCount} characters) — it might be a scan or the wrong file. I'll coach from what I could extract; double-check you picked the right PDF.`;
    }
    return `I can read ${label} in full — enough to coach you on what it actually says.`;
  }
  if (entry.status === "abstract_only") {
    return `For ${label}, I only have a short summary from the page, not the full article. If you can upload the PDF, I can work from the whole thing. You can skip that too — it won't block anything.`;
  }
  return `I couldn't open ${label} (broken link, paywall, or a page that won't load). If you have the PDF, upload it here. Skipping is fine.`;
}

/** Plain student-facing lines for the intake Pau chat (no markdown). */
export function intakeSourceCheckParas(entries: IntakeSourceCheckEntry[]): string[] {
  if (!entries.length) return [];
  const full = entries.filter((e) => e.status === "readable_full");
  const partial = entries.filter((e) => e.status === "abstract_only");
  const blocked = entries.filter((e) => e.status === "unreadable");
  if (entries.length === 1) return [lineFor(entries[0]!)];

  const out: string[] = [];
  for (const row of full) out.push(lineFor(row));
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

export function intakeSourceChecksNeedingPdf(entries: IntakeSourceCheckEntry[]): IntakeSourceCheckEntry[] {
  return entries.filter((e) => statusNeedsPdf(e.status));
}