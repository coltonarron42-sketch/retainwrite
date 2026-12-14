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
