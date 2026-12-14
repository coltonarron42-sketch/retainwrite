/**
 * Which Skeleton section the chat is about right now (P2 #442). One answer feeds
 * the section sent with each message and the section in the page address:
 * the section Pau last announced, else the one the page opened on, else the
 * first section with none of the student's writing yet.
 */
type SecLike = {
  id: string;
  order: number;
  sentences: readonly unknown[];
  prose: string;
  notes: readonly { text: string }[];
};

export function sectionHasWriting(sec: SecLike): boolean {
  return (
    sec.sentences.length > 0 ||
    sec.prose.trim().length > 0 ||
    sec.notes.some((n) => n.text.trim().length > 0)
  );
}

/**
 * A section has the student's writing when it holds their sentences or prose. A note is an idea
 * saved for later, not writing, so a note-only section is still empty for Flow Check (P2 #440).
 */
export function sectionHasStudentText(sec: Pick<SecLike, "sentences" | "prose">): boolean {
  return sec.sentences.length > 0 || sec.prose.trim().length > 0;
}

export function activeSectionFor<S extends SecLike>(input: {
  doc: { sections: readonly S[] };
  pauSectionId?: string | null;
  urlSectionId?: string | null;
}): S | null {
  const secs = input.doc.sections.slice().sort((a, b) => a.order - b.order);
  const byId = (id: string | null | undefined) => (id ? (secs.filter((s) => s.id === id)[0] ?? null) : null);
  return (
    byId(input.pauSectionId) ??
    byId(input.urlSectionId) ??
    secs.filter((s) => !sectionHasWriting(s))[0] ??
    secs[0] ??
    null
  );
}

/** A short spoken name for a section ("summary paragraph"), cut before the rubric wording. */
export function sectionLabel(title: string): string {
  const t = title.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const cut = t.split(/\s+(?:leading|presenting|restating|supporting|tying|of|that|which|with|about)\b/i)[0] ?? t;
  return cut.trim().toLowerCase() || t;
}

/**
 * Which surface the paper's chat page shows (P2 #447). The coaching chat is home: the page opened
 * with ?mode=coach or ?section=, or a student who chose "Back to coaching", always gets the chat,
 * whatever the stored Flow Check progress says. Flow Check shows only when asked for or resumed.
 */
export function showFlowChecksSurface(input: {
  flowChecksRevealed: boolean;
  backToChat: boolean;
  openCoach: boolean;
  isLaterStage: boolean;
  flowChecksOpen: boolean;
  flowByStep: boolean;
  flowByScreen: boolean;
}): boolean {
  if (input.flowChecksRevealed) return true;
  if (input.backToChat || input.openCoach) return false;
  return input.isLaterStage && (input.flowChecksOpen || input.flowByStep || input.flowByScreen);
}

/** ?mode=coach and ?section= send a paper that is still being drafted to the chat; one already at formatting or export keeps its later step. */
export function coachLinkWinsOverFlow(input: {
  openCoach: boolean;
  currentStage: number;
  laterStep: string | null;
  resumeScreen: string | null;
}): boolean {
  const past =
    input.currentStage >= 5 ||
    input.laterStep === "formatting" ||
    input.laterStep === "export" ||
    input.resumeScreen === "formatting" ||
    input.resumeScreen === "export";
  return input.openCoach && !past;
}
