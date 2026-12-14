// Pure structural and note editing helpers for the v3 Floating Skeleton.
import type { SharedDocumentOp, SharedDocumentSection, SharedNoteTone } from "@/lib/papers/shared-document";

export function buildReorderIds(
  sections: readonly { id: string }[],
  fromPos: number,
  toPos: number,
): string[] {
  const ids = sections.map((sec) => sec.id);
  if (
    fromPos === toPos ||
    fromPos < 0 ||
    toPos < 0 ||
    fromPos >= ids.length ||
    toPos >= ids.length
  ) {
    return ids;
  }
  const next = ids.slice();
  const [moved] = next.splice(fromPos, 1);
  if (moved !== undefined) {
    next.splice(toPos, 0, moved);
  }
  return next;
}

export function moveSectionByDelta(
  sections: readonly { id: string }[],
  sectionId: string,
  delta: -1 | 1,
): string[] | null {
  let currentPos = -1;
  for (let pos = 0; pos < sections.length; pos += 1) {
    if (sections[pos]!.id === sectionId) {
      currentPos = pos;
      break;
    }
  }
  if (currentPos < 0) return null;
  const targetPos = currentPos + delta;
  if (targetPos < 0 || targetPos >= sections.length) return null;
  return buildReorderIds(sections, currentPos, targetPos);
}

export function buildDeleteSectionUndoOps(
  deletedSection: SharedDocumentSection,
  priorPos: number,
): SharedDocumentOp[] {
  const insertAt = Math.max(0, priorPos);
  const ops: SharedDocumentOp[] = [
    {
      type: "add_section",
      id: deletedSection.id,
      title: deletedSection.title,
      role: deletedSection.role,
      status: deletedSection.status,
      insertAt,
    },
  ];

  if (deletedSection.notes.length > 0) {
    ops.push({
      type: "set_section_notes",
      sectionId: deletedSection.id,
      notes: deletedSection.notes.map((note) => ({
        id: note.id,
        text: note.text,
        addressed: Boolean(note.addressed),
        ...(note.tone ? { tone: note.tone } : {}),
      })),
    });
  }

  const orderedSentences = deletedSection.sentences
    .slice()
    .sort((a, b) => a.order - b.order)
    .filter((sent) => sent.text.trim().length > 0);

  if (orderedSentences.length > 0) {
    orderedSentences.forEach((sent, slot) => {
      ops.push({
        type: "insert_sentence",
        sectionId: deletedSection.id,
        insertAt: slot,
        text: sent.text,
        ...(sent.sourceIdeaIds.length > 0 ? { sourceIdeaIds: [...sent.sourceIdeaIds] } : {}),
      });
    });
  } else if (deletedSection.prose.trim().length > 0) {
    ops.push({
      type: "set_section_prose",
      sectionId: deletedSection.id,
      prose: deletedSection.prose,
    });
  }

  return ops;
}

export function editNoteInSection(
  allNotes: readonly { id: string; text: string; addressed?: boolean; tone?: SharedNoteTone }[],
  noteId: string,
  nextText: string,
): { id: string; text: string; addressed: boolean; tone?: SharedNoteTone }[] {
  const trimmed = nextText.trim();
  const out: { id: string; text: string; addressed: boolean; tone?: SharedNoteTone }[] = [];
  for (const note of allNotes) {
    if (note.id !== noteId) {
      out.push({
        id: note.id,
        text: note.text,
        addressed: Boolean(note.addressed),
        ...(note.tone ? { tone: note.tone } : {}),
      });
      continue;
    }
    if (trimmed.length > 0) {
      out.push({
        id: note.id,
        text: trimmed,
        addressed: Boolean(note.addressed),
        ...(note.tone ? { tone: note.tone } : {}),
      });
    }
  }
  return out;
}
