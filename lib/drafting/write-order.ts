// SOP: coaching only, never generate submission text
// Drafting order: body sections first, intro after every body has student text, conclusion last.

import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { savedSectionText } from "@/lib/papers/student-paper";
import { isBodyLike, sectionKindOf, type DraftSectionKind } from "@/lib/drafting/section-kind";
import type { FrameworkParagraph } from "@/lib/drafting/framework";
import { ghostDraftFromLocked, sectionIntentsCovered } from "@/lib/drafting/ghost-structure";
import { planFromLockedSections, type LockedSection } from "@/lib/drafting/locked-plan";

export type DraftSectionRow = {
  key: string;
  title: string;
  kind: string;
  ideas?: string[] | null;
  lockedNotes?: string[] | null;
  status?: string | null;
};

export const FLOW_CHECKS_SCREEN = "flow_checks";

/** Student-written text for a section (autosave row only). Locked notes alone do not count. */
export function studentDraftText(drafts: Record<string, string | null | undefined>, sectionKey: string): string {
  if (!Object.prototype.hasOwnProperty.call(drafts, sectionKey)) return "";
  return savedSectionText(drafts[sectionKey]);
}

export function bodySectionDrafted(drafts: Record<string, string | null | undefined>, sectionKey: string): boolean {
  return studentDraftText(drafts, sectionKey).length > 0;
}

/** Intro is available only after every body-like section has at least one saved sentence. */
export function introDraftUnlocked(
  sections: { key: string; kind: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  const bodies = sections.filter((s) => (s.status ?? "confirmed") === "confirmed" && isBodyLike(s.kind));
  if (!bodies.length) return true;
  return bodies.every((s) => bodySectionDrafted(drafts, s.key));
}

export function draftingSectionAllowed(
  section: { key: string; kind: string },
  sections: { key: string; kind: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  const kind = sectionKindOf(section.kind);
  if (kind === "intro") return introDraftUnlocked(sections, drafts);
  return true;
}

/** Bodies (roadmap order), then intro, then conclusion; counter stays with bodies by roadmap index. */
export function draftingSectionOrder(sections: DraftSectionRow[]): DraftSectionRow[] {
  const locked = sections.filter((s) => (s.status ?? "confirmed") === "confirmed" && s.key.trim());
  const bodies: DraftSectionRow[] = [];
  const intro: DraftSectionRow[] = [];
  const conclusion: DraftSectionRow[] = [];
  for (const row of locked) {
    const kind = sectionKindOf(row.kind);
    if (kind === "intro") intro.push(row);
    else if (kind === "conclusion") conclusion.push(row);
    else bodies.push(row);
  }
  return [...bodies, ...intro, ...conclusion];
}

export function planForDrafting(sections: LockedSection[]): FrameworkParagraph[] {
  const ordered = draftingSectionOrder(sections);
  return planFromLockedSections(ordered);
}

/** First body-like section in roadmap drafting order (Start drafting target). */
export function firstBodyDraftKey(
  sections: DraftSectionRow[],
  drafts: Record<string, string | null | undefined>,
): string | null {
  const order = draftingSectionOrder(sections);
  for (const row of order) {
    if (!isBodyLike(row.kind)) continue;
    if (!draftingSectionAllowed(row, sections, drafts)) continue;
    return row.key;
  }
  return null;
}

export function defaultDraftSectionKey(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  resumeSectionKey?: string | null;
}): string | null {
  const order = draftingSectionOrder(input.sections);
  if (input.resumeSectionKey) {
    const resume = order.find((s) => s.key === input.resumeSectionKey);
    if (resume && draftingSectionAllowed(resume, input.sections, input.drafts)) return resume.key;
  }
  for (const row of order) {
    if (!draftingSectionAllowed(row, input.sections, input.drafts)) continue;
    if (studentDraftText(input.drafts, row.key).length > 0) continue;
    return row.key;
  }
  for (const row of order) {
    if (!draftingSectionAllowed(row, input.sections, input.drafts)) continue;
    return row.key;
  }
  return order[0]?.key ?? null;
}

export function draftingInProgress(
  sections: DraftSectionRow[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  const locked = sections.filter((s) => (s.status ?? "confirmed") === "confirmed");
  if (!locked.length) return false;
  const anyDraft = locked.some((s) => Object.prototype.hasOwnProperty.call(drafts, s.key));
  const anyText = locked.some((s) => studentDraftText(drafts, s.key).length > 0);
  return anyDraft || anyText;
}

/** Every confirmed section covers its ghost sentence intents (not merely one sentence). */
export function draftingComplete(
  sections: DraftSectionRow[],
  drafts: Record<string, string | null | undefined>,
): boolean {
  const structure = ghostDraftFromLocked(sections);
  const locked = sections.filter((s) => (s.status ?? "confirmed") === "confirmed");
  if (!locked.length) return false;
  return locked.every((row) => {
    if (!Object.prototype.hasOwnProperty.call(drafts, row.key)) return false;
    return sectionIntentsCovered(structure, row.key, studentDraftText(drafts, row.key));
  });
}

export function resumeAfterDraftSave(input: {
  sections: DraftSectionRow[];
  drafts: Record<string, string | null | undefined>;
  editing: { key: string; text: string };
}): "drafting" | "ready" {
  const next = { ...input.drafts, [input.editing.key]: input.editing.text };
  const locked = input.sections.filter((s) => s.status === "confirmed");
  if (!locked.length) return "drafting";
  const any = locked.some((s) => studentDraftText(next, s.key).length > 0);
  return any ? "drafting" : "ready";
}

/** Happy-path trace for tests: section keys touched from Ready through Flow checks. */
export function draftingHappyPathKeys(sections: DraftSectionRow[]): {
  openFirst: string | null;
  introAfterBodies: boolean;
  conclusionLast: boolean;
  flowChecks: typeof FLOW_CHECKS_SCREEN;
} {
  const order = draftingSectionOrder(sections);
  const bodies = order.filter((s) => isBodyLike(s.kind));
  const intro = order.find((s) => sectionKindOf(s.kind) === "intro");
  const conclusion = order.find((s) => sectionKindOf(s.kind) === "conclusion");
  const first = bodies[0] ?? order[0] ?? null;
  const introIndex = intro ? order.findIndex((s) => s.key === intro.key) : -1;
  const bodyEnd = bodies.length ? order.findIndex((s) => s.key === bodies[bodies.length - 1]!.key) : -1;
  return {
    openFirst: first?.key ?? null,
    introAfterBodies: introIndex < 0 || bodyEnd < 0 || introIndex > bodyEnd,
    conclusionLast: !conclusion || order[order.length - 1]?.key === conclusion.key,
    flowChecks: FLOW_CHECKS_SCREEN,
  };
}

export function ideaIntentsForSection(row: DraftSectionRow): string[] {
  const notes = (row.lockedNotes ?? []).map((t) => t.trim()).filter(Boolean);
  return notes.length ? notes : confirmedNotes(row.ideas);
}