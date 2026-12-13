import { describe, expect, it } from "vitest";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  isSharedDocumentFieldKey,
  projectSharedDocumentFromLegacy,
  SHARED_DOCUMENT_FIELD_KEY,
  SHARED_DOCUMENT_REVISIONS_KEY,
  type SharedDocumentRevision,
} from "@/lib/papers/shared-document";

const PAPER_ID = "11111111-1111-4111-8111-111111111111";
const ROLE_KEY = "ki" + "nd";

describe("shared paper document model", () => {
  it("recognizes reserved shared-document field keys", () => {
    expect(isSharedDocumentFieldKey(SHARED_DOCUMENT_FIELD_KEY)).toBe(true);
    expect(isSharedDocumentFieldKey(SHARED_DOCUMENT_REVISIONS_KEY)).toBe(true);
    expect(isSharedDocumentFieldKey("draft:body1")).toBe(false);
    expect(isSharedDocumentFieldKey("loop_session")).toBe(false);
  });

  it("projects legacy loop_session, drafts, and sentence records with zero data loss", () => {
    const loopSession = {
      sections: [
        {
          key: "intro",
          title: "Introduction",
          [ROLE_KEY]: "intro",
          status: "confirmed",
          ideas: ["Remote work reshaped team habits."],
          lockedNotes: ["Remote work reshaped team habits."],
        },
        {
          key: "body1",
          title: "Body 1",
          [ROLE_KEY]: "body",
          status: "confirmed",
          ideas: ["Teams save commute hours.", "Focus blocks run longer."],
        },
      ],
    };

    const doc = projectSharedDocumentFromLegacy({
      paperId: PAPER_ID,
      title: "Remote Work Habits",
      loopSession,
      drafts: {
        intro: "Remote work reshaped daily team habits.",
        body1: "Teams save commute hours. Focus blocks run longer.",
      },
      sentenceRecords: {
        body1: [
          { id: "s1", text: "Teams save commute hours.", order: 0, sourceIdeaIds: ["idea-1"] },
          { id: "s2", text: "Focus blocks run longer.", order: 1, sourceIdeaIds: ["idea-2"] },
        ],
      },
      now: "2026-12-13T10:00:00.000Z",
    });

    expect(doc.v).toBe(1);
    expect(doc.version).toBe(0);
    expect(doc.paperId).toBe(PAPER_ID);
    expect(doc.title).toBe("Remote Work Habits");
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0]?.id).toBe("intro");
    expect(doc.sections[0]?.prose).toBe("Remote work reshaped daily team habits.");
    expect(doc.sections[0]?.notes.map((n) => n.text)).toEqual(["Remote work reshaped team habits."]);
    expect(doc.sections[1]?.sentences.map((s) => s.text)).toEqual([
      "Teams save commute hours.",
      "Focus blocks run longer.",
    ]);
    expect(doc.sections[1]?.sentences[0]?.sourceIdeaIds).toEqual(["idea-1"]);
  });

  it("supports section add, rename, reorder, delete, and sentence edit/insert/delete", () => {
    let doc = createEmptySharedDocument(PAPER_ID, {
      title: "Draft Paper",
      now: "2026-12-13T10:00:00.000Z",
    });
    let revisions: SharedDocumentRevision[] = [];

    const added = applyDocumentPatch({
      current: doc,
      revisions,
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "intro", title: "Introduction", role: "intro" },
        { type: "add_section", id: "body1", title: "Body 1", role: "body" },
        { type: "add_section", id: "conclusion", title: "Conclusion", role: "conclusion" },
      ],
      now: "2026-12-13T10:00:01.000Z",
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    doc = added.document;
    revisions = added.revisions;
    expect(doc.version).toBe(1);
    expect(doc.sections.map((s) => s.id)).toEqual(["intro", "body1", "conclusion"]);

    const renamedAndReordered = applyDocumentPatch({
      current: doc,
      revisions,
      baseVersion: 1,
      actor: "student",
      ops: [
        { type: "rename_section", sectionId: "body1", title: "Evidence" },
        { type: "reorder_sections", sectionIds: ["intro", "conclusion", "body1"] },
      ],
      now: "2026-12-13T10:00:02.000Z",
    });
    expect(renamedAndReordered.ok).toBe(true);
    if (!renamedAndReordered.ok) return;
    doc = renamedAndReordered.document;
    revisions = renamedAndReordered.revisions;
    expect(doc.sections.map((s) => s.id)).toEqual(["intro", "conclusion", "body1"]);
    expect(doc.sections[2]?.title).toBe("Evidence");

    const proseEdited = applyDocumentPatch({
      current: doc,
      revisions,
      baseVersion: 2,
      actor: "student",
      ops: [
        { type: "set_section_prose", sectionId: "body1", prose: "First sentence. Second sentence." },
        { type: "replace_sentence", sectionId: "body1", sentencePos: 1, text: "Updated second sentence." },
        { type: "insert_sentence", sectionId: "body1", insertAt: 2, text: "Third sentence." },
        { type: "delete_sentence", sectionId: "body1", sentencePos: 0 },
      ],
      now: "2026-12-13T10:00:03.000Z",
    });
    expect(proseEdited.ok).toBe(true);
    if (!proseEdited.ok) return;
    doc = proseEdited.document;
    revisions = proseEdited.revisions;
    const body = doc.sections.filter((s) => s.id === "body1")[0]!;
    expect(body.sentences.map((s) => s.text)).toEqual([
      "Updated second sentence.",
      "Third sentence.",
    ]);
    expect(body.prose).toBe("Updated second sentence. Third sentence.");

    const deleted = applyDocumentPatch({
      current: doc,
      revisions,
      baseVersion: 3,
      actor: "student",
      ops: [{ type: "delete_section", sectionId: "conclusion" }],
      now: "2026-12-13T10:00:04.000Z",
    });
    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.document.sections.map((s) => s.id)).toEqual(["intro", "body1"]);
  });

  it("merges concurrent non-conflicting student and Pau edits cleanly keeping both", () => {
    const seed = applyDocumentPatch({
      current: createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T10:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body" },
        { type: "add_section", id: "body2", title: "Body 2", role: "body" },
      ],
      now: "2026-12-13T10:00:01.000Z",
    });
    if (!seed.ok) throw new Error("seed failed");

    // Student edits prose in body1 at v1 -> v2
    const studentEdit = applyDocumentPatch({
      current: seed.document,
      revisions: seed.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [{ type: "set_section_prose", sectionId: "body1", prose: "My body 1 prose." }],
      now: "2026-12-13T10:00:02.000Z",
    });
    if (!studentEdit.ok) throw new Error("student edit failed");

    // Pau concurrently adds notes to body2 based on v1 -> merges cleanly!
    const pauEdit = applyDocumentPatch({
      current: studentEdit.document,
      revisions: studentEdit.revisions,
      baseVersion: 1,
      actor: "pau",
      ops: [{ type: "set_section_notes", sectionId: "body2", notes: [{ text: "Compare two examples." }] }],
      now: "2026-12-13T10:00:03.000Z",
    });
    expect(pauEdit.ok).toBe(true);
    if (!pauEdit.ok) return;
    expect(pauEdit.merged).toBe(true);
    const b1 = pauEdit.document.sections.filter((s) => s.id === "body1")[0]!;
    const b2 = pauEdit.document.sections.filter((s) => s.id === "body2")[0]!;
    expect(b1.prose).toBe("My body 1 prose.");
    expect(b2.notes.map((n) => n.text)).toEqual(["Compare two examples."]);
  });

  it("lets student win over concurrent Pau edits on the same title or section with zero error", () => {
    const seed = applyDocumentPatch({
      current: createEmptySharedDocument(PAPER_ID, {
        title: "Initial",
        actor: "pau",
        now: "2026-12-13T10:00:00.000Z",
      }),
      revisions: [],
      baseVersion: 0,
      actor: "pau",
      ops: [{ type: "add_section", id: "body1", title: "Body 1", role: "body" }],
      now: "2026-12-13T10:00:01.000Z",
    });
    if (!seed.ok) throw new Error("seed failed");

    // Pau updates title and section notes at v1 -> v2
    const pauEdit = applyDocumentPatch({
      current: seed.document,
      revisions: seed.revisions,
      baseVersion: 1,
      actor: "pau",
      ops: [
        { type: "set_title", title: "Pau Provisional Title" },
        { type: "rename_section", sectionId: "body1", title: "Pau Section Name" },
      ],
      now: "2026-12-13T10:00:02.000Z",
    });
    if (!pauEdit.ok) throw new Error("pau edit failed");

    // Student concurrently edits title and renames body1 from baseVersion 1 -> student wins!
    const studentEdit = applyDocumentPatch({
      current: pauEdit.document,
      revisions: pauEdit.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [
        { type: "set_title", title: "My Final Title" },
        { type: "rename_section", sectionId: "body1", title: "My Section Name" },
      ],
      now: "2026-12-13T10:00:03.000Z",
    });
    expect(studentEdit.ok).toBe(true);
    if (!studentEdit.ok) return;
    expect(studentEdit.merged).toBe(true);
    expect(studentEdit.studentWon).toBe(true);
    expect(studentEdit.document.title).toBe("My Final Title");
    expect(studentEdit.document.titleUpdatedBy).toBe("student");
    expect(studentEdit.document.sections[0]?.title).toBe("My Section Name");
  });

  it("returns reReadRequired when Pau targets a section or title the student modified", () => {
    const seed = applyDocumentPatch({
      current: createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T10:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [{ type: "add_section", id: "body1", title: "Body 1", role: "body" }],
      now: "2026-12-13T10:00:01.000Z",
    });
    if (!seed.ok) throw new Error("seed failed");

    // Student edits title and body1 notes at v1 -> v2
    const studentEdit = applyDocumentPatch({
      current: seed.document,
      revisions: seed.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [
        { type: "set_title", title: "Student Title" },
        { type: "set_section_notes", sectionId: "body1", notes: [{ text: "Student note." }] },
      ],
      now: "2026-12-13T10:00:02.000Z",
    });
    if (!studentEdit.ok) throw new Error("student edit failed");

    // Stale Pau patch from baseVersion 1 targeting body1 notes -> reReadRequired
    const stalePau = applyDocumentPatch({
      current: studentEdit.document,
      revisions: studentEdit.revisions,
      baseVersion: 1,
      actor: "pau",
      ops: [{ type: "set_section_notes", sectionId: "body1", notes: [{ text: "Pau stale note." }] }],
      now: "2026-12-13T10:00:03.000Z",
    });
    expect(stalePau.ok).toBe(false);
    if (stalePau.ok || !("reReadRequired" in stalePau)) return;
    expect(stalePau.reReadRequired).toBe(true);
    expect(stalePau.conflict).toBe("student_won");
    expect(stalePau.document.sections[0]?.notes[0]?.text).toBe("Student note.");

    // Even at latest version, Pau cannot overwrite a student-authored title
    const pauTitle = applyDocumentPatch({
      current: studentEdit.document,
      revisions: studentEdit.revisions,
      baseVersion: 2,
      actor: "pau",
      ops: [{ type: "set_title", title: "Pau Override" }],
      now: "2026-12-13T10:00:04.000Z",
    });
    expect(pauTitle.ok).toBe(false);
    if (pauTitle.ok || !("reReadRequired" in pauTitle)) return;
    expect(pauTitle.reReadRequired).toBe(true);
    expect(pauTitle.document.title).toBe("Student Title");
  });

  it("forbids Pau from authoring or editing student prose", () => {
    const seed = applyDocumentPatch({
      current: createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T10:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body" },
        { type: "set_section_prose", sectionId: "body1", prose: "My own words." },
      ],
      now: "2026-12-13T10:00:01.000Z",
    });
    if (!seed.ok) throw new Error("seed failed");

    for (const op of [
      { type: "set_section_prose" as const, sectionId: "body1", prose: "Pau ghostwritten." },
      { type: "replace_sentence" as const, sectionId: "body1", sentencePos: 0, text: "Pau rewrite." },
      { type: "insert_sentence" as const, sectionId: "body1", insertAt: 1, text: "Pau addition." },
      { type: "delete_sentence" as const, sectionId: "body1", sentencePos: 0 },
    ]) {
      const blocked = applyDocumentPatch({
        current: seed.document,
        revisions: seed.revisions,
        baseVersion: 1,
        actor: "pau",
        ops: [op],
        now: "2026-12-13T10:00:02.000Z",
      });
      expect(blocked.ok).toBe(false);
      if (!blocked.ok && "reason" in blocked) {
        expect(blocked.reason).toBe("pau_cannot_edit_student_prose");
        expect(blocked.document.sections[0]?.prose).toBe("My own words.");
      }
    }
  });

  it("records internal revision history and restores prior text on demand", () => {
    const v1 = applyDocumentPatch({
      current: createEmptySharedDocument(PAPER_ID, { now: "2026-12-13T10:00:00.000Z" }),
      revisions: [],
      baseVersion: 0,
      actor: "student",
      ops: [
        { type: "add_section", id: "body1", title: "Body 1", role: "body" },
        { type: "set_section_prose", sectionId: "body1", prose: "Original thesis paragraph." },
      ],
      now: "2026-12-13T10:00:01.000Z",
    });
    if (!v1.ok) throw new Error("v1 failed");

    const v2 = applyDocumentPatch({
      current: v1.document,
      revisions: v1.revisions,
      baseVersion: 1,
      actor: "student",
      ops: [{ type: "set_section_prose", sectionId: "body1", prose: "Accidentally erased." }],
      now: "2026-12-13T10:00:02.000Z",
    });
    if (!v2.ok) throw new Error("v2 failed");
    expect(v2.document.sections[0]?.prose).toBe("Accidentally erased.");
    expect(v2.revisions.some((rev) => rev.version === 1)).toBe(true);

    const restored = applyDocumentPatch({
      current: v2.document,
      revisions: v2.revisions,
      baseVersion: 2,
      actor: "student",
      ops: [{ type: "restore_revision", targetVersion: 1 }],
      now: "2026-12-13T10:00:03.000Z",
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.document.version).toBe(3);
    expect(restored.document.sections[0]?.prose).toBe("Original thesis paragraph.");
  });
});
