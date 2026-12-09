/** Instructor names must be labeled on the sheet, not confused with the paper's subject. */

function normSheet(text: string): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Sheet explicitly names the teacher (labeled line or "your instructor Prof. …"). */
export function instructorLabeledOnSheet(sheetText: string, name: string): boolean {
  const sheet = normSheet(sheetText);
  const n = normSheet(name);
  if (!sheet || !n || n.length < 3) return false;
  const labeled =
    new RegExp(
      `(?:^|[\\n.])\\s*(?:instructor|professor|teacher|lecturer)\\s*:\\s*${escapeRe(n)}\\b`,
      "im",
    ).test(sheet) ||
    new RegExp(`\\b(?:your\\s+)?instructor\\s+(?:is\\s+)?${escapeRe(n)}\\b`, "i").test(sheet) ||
    new RegExp(`\\btaught\\s+by\\s+${escapeRe(n)}\\b`, "i").test(sheet);
  if (labeled) return true;
  const prof = n.match(/^(?:Prof\.|Professor|Dr\.)\s+(.+)$/i);
  if (prof) {
    return new RegExp(
      `(?:instructor|professor|teacher)\\s*:\\s*(?:Prof\\.|Professor|Dr\\.)?\\s*${escapeRe(prof[1]!.trim())}\\b`,
      "i",
    ).test(sheet);
  }
  return false;
}

/**
 * True when the name appears only as part of a longer subject reference
 * (e.g. "Dr. Martin Luther King's protests").
 */
export function instructorEmbeddedInSubject(sheetText: string, name: string): boolean {
  const sheet = normSheet(sheetText);
  const n = normSheet(name);
  if (!sheet || !n) return false;
  const core = n.replace(/^(?:Prof\.|Professor|Dr\.|Mr\.|Ms\.|Mrs\.)\s+/i, "").trim();
  if (!core) return false;
  const re = new RegExp(
    `(?:Prof\\.|Professor|Dr\\.|Mr\\.|Ms\\.|Mrs\\.)?\\s*${escapeRe(core)}(?:\\s+[A-Z][\\w'’-]+)*(?:'s|’s)?\\s+`,
    "i",
  );
  return re.test(sheet) && !instructorLabeledOnSheet(sheetText, n);
}

import type { AssignmentRequirements } from "@/lib/assignment/schema";

function instructorNamesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  return normSheet(a ?? "").toLowerCase() === normSheet(b ?? "").toLowerCase();
}

/**
 * Heading panel / stored choices: keep student-typed names. Only drop an instructor
 * when it matches the (untrusted) extracted requirements value.
 */
export function headingInstructorForFormatting(input: {
  sheetText: string;
  extractedInstructor?: string | null;
  studentInstructor?: string | null;
}): string | undefined {
  const student = normSheet(input.studentInstructor ?? "");
  if (!student) return undefined;
  const extracted = normSheet(input.extractedInstructor ?? "");
  if (!extracted || !instructorNamesMatch(student, extracted)) return student;
  const trusted = trustedInstructorName(input.sheetText, extracted);
  return trusted ? student : undefined;
}

export function trustedInstructorName(sheetText: string, name: string | null | undefined): string | null {
  const n = normSheet(name ?? "");
  if (!n || n.length > 80) return null;
  if (instructorEmbeddedInSubject(sheetText, n)) return null;
  if (instructorLabeledOnSheet(sheetText, n)) return n;
  return null;
}

/** Drop mis-parsed subject names before requirements are stored or replayed. */
export function requirementsWithTrustedInstructor(
  requirements: AssignmentRequirements,
  sheetText: string,
): AssignmentRequirements {
  const raw = requirements.instructor?.value;
  if (!raw?.trim()) return requirements;
  const trusted = trustedInstructorName(sheetText, raw);
  if (trusted === raw.trim()) return requirements;
  const next = { ...requirements };
  if (trusted) {
    next.instructor = { ...requirements.instructor!, value: trusted };
  } else {
    delete next.instructor;
  }
  return next;
}