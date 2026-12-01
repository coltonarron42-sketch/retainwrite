// SOP: coaching only, never generate submission text.

import { sectionPurpose } from "@/lib/stage1/paper-context";
import { capitalizeJobLead, finishJobSentence, type SectionPlace } from "@/lib/stage1/assignment-sections";

/** Locked Stage 2 copy (t268u / research-lead spec v1.0). */

export const LEAD_DROPPED = "We couldn't verify this lead, so we dropped it.";
export const TO_VERIFY = "To verify";
export const PICK_THIS_LEAD = "Pick this lead";
export const PICK_ANYWAY = "Pick anyway";
export const OUTSIDE_THE_BOX = "Outside the box";
export const REPORTED_NOT_CONFIRMED = "Reported, not confirmed.";
export const SHOW_MORE_LEADS = "Show me 3–5 more";
export const REQUEST_LEADS = "Show me research leads";
export const HOW_I_WILL_USE = "How I'll use this";
export const LISTEN_SUMMARY = "Listen";
export const CONFIRM_NOT_YET = "Not yet";
export const CONFIRM_LOCK = "Yes, lock it in";
export const NEEDS_ATTENTION = "needs attention";
export const LEAD_GRADE_NOTE = "This is a lead to check, not a source you can cite yet.";
export const WILDCARD_SKIPPED_CAP = "wildcard_skipped_cap";

export function controversyFlag(name: string, note?: string | null): string | null {
  const raw = note?.trim() ?? "";
  if (!raw) return null;
  if (/reported,\s*not confirmed/i.test(raw)) return raw.endsWith(".") ? raw : `${raw}.`;
  const who = name.trim() || "this figure";
  return `Some coverage of ${who} is controversial. ${REPORTED_NOT_CONFIRMED}`;
}

export function confirmMovingForwardPrompt(leader: string | null | undefined, style: string | null | undefined): string {
  const who = (leader ?? "").trim();
  const how = (style ?? "").trim();
  if (who && how) return `Are you comfortable moving forward with ${who} and ${how}?`;
  if (who) return `Are you comfortable moving forward with ${who}?`;
  if (how) return `Are you comfortable moving forward with ${how}?`;
  return "Are you comfortable moving forward with this?";
}

/** The confirm read-back: their own note, then the usual lock question. */
export function noteReadBack(note: string): string {
  const idea = note.replace(/\s+/g, " ").trim();
  const ask = confirmMovingForwardPrompt(null, null);
  if (!idea) return ask;
  return `Your note: ${idea} ${ask}`;
}

const GENERIC_SECTION_JOB = "Each section has one job in your paper; this is where you work out yours.";

/** Opening teach lines follow position. The title does not choose them. */
export const FIRST_SECTION_TEACH = "The introduction hooks your reader and tells them what you'll argue.";
export const MIDDLE_SECTION_TEACH = "This part develops one piece of your argument and the example that shows it.";
export const LAST_SECTION_TEACH = "The conclusion pulls it together: why your point matters, without just repeating it.";

/** "Section 2 of 3 · Title" and, only when a job exists, ": job". No dangling colon. */
export function sectionStepLabel(index: number, count: number, title: string, job: string | null | undefined): string {
  const name = title.replace(/\s+/g, " ").trim() || "This section";
  const line = finishJobSentence(capitalizeJobLead(job ?? ""));
  const head = `Section ${index + 1} of ${count} · ${name}`;
  if (!line || line.toLowerCase() === name.toLowerCase()) return head;
  return `${head}: ${line}`;
}

/** One-line teach for this section (QA #106). Position wins over the title. */
export function sectionTeachLine(title: string, place?: SectionPlace | null): string {
  if (place === "first") return FIRST_SECTION_TEACH;
  if (place === "last") return LAST_SECTION_TEACH;
  if (place === "middle") return MIDDLE_SECTION_TEACH;
  const t = title.replace(/\s+/g, " ").trim() || "this section";
  if (/^body\s*\d/i.test(t)) return `Your ${t} is where you develop one main example and the evidence that shows it.`;
  const purpose = sectionPurpose(t);
  if (purpose !== GENERIC_SECTION_JOB) return purpose;
  return MIDDLE_SECTION_TEACH;
}
