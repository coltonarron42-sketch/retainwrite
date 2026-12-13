/**
 * PC-38 (Colton t265u, Nov 28, 2026): Stage 1 intake matches the SOP used for Angie's paper.
 * Upload first (photos, screenshots, PDFs, paste), no free-write gate, a read-back that names the
 * sections, length, citation style and what success looks like, a single Begin coaching button
 * (no ideas / starting-point question), and autosave of the assignment box and summary corrections
 * so a refresh loses nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSIGNMENT_ACCEPT } from "@/lib/assignment/file-types";
import {
  ASSIGNMENT_DRAFT_FIELD,
  emptyAssignmentDraft,
  parseAssignmentDraft,
  reattachNote,
  restoreAssignmentDraft,
  serializeAssignmentDraft,
} from "@/lib/stage1/assignment-draft";
import { ASSIGNMENT_UPLOAD_HINT, BEGIN_COACHING } from "@/lib/stage1/chat-copy";
import { INTAKE_CHAT_KEY as CONFIRM_CHAT_FIELD } from "@/lib/stage1/source-capture";
import { toneIssues } from "@/lib/coach/tone";

const read = (p: string) => readFileSync(p, "utf8");

describe("upload first, never a long typed answer", () => {
  it("photos, screenshots (png), PDFs and pasted text are all accepted", () => {
    for (const t of [".pdf", ".png", ".jpg", ".heic", ".docx", ".txt", "image/png", "application/pdf"]) expect(ASSIGNMENT_ACCEPT).toContain(t);
  });
  it("the upload screen says uploading beats typing", () => {
    expect(ASSIGNMENT_UPLOAD_HINT).toMatch(/Photos, screenshots, PDFs/);
    expect(ASSIGNMENT_UPLOAD_HINT).toMatch(/No need to type it all out/);
    expect(toneIssues(ASSIGNMENT_UPLOAD_HINT)).toEqual([]);
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("{ASSIGNMENT_UPLOAD_HINT}");
  });
  it("voice persona never asks for a writing sample", () => {
    expect(read("lib/voice/realtime/persona.ts")).toMatch(/never ask for a writing sample/i);
  });
});

describe("Begin coaching, no ideas question (t268u)", () => {
  it("the summary's single CTA is Begin coaching", () => {
    expect(BEGIN_COACHING).toBe("Begin coaching");
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("await completeStage1()");
    expect(toneIssues(BEGIN_COACHING)).toEqual([]);
  });
  it("new papers do not ask the ideas / starting-point question in Stage 1", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).not.toContain("for (const step of ideasPlan(answers, nudgeContext(brief)))");
    expect(intake).toContain("The research conversation starts in Stage 2");
  });
  it("intake/complete accepts an empty answers list", () => {
    const route = read("app/api/papers/[paperId]/intake/complete/route.ts");
    expect(route).toContain("answers: z.array(answerSchema).default([])");
    expect(route).not.toContain("answers: z.array(answerSchema).min(1)");
  });
});

describe("autosave of the assignment box (survives a refresh before Send)", () => {
  it("never uses a stage1: key (that would flip a fresh paper to the old Stage 1 plan)", () => {
    expect(ASSIGNMENT_DRAFT_FIELD.startsWith("stage1:")).toBe(false);
    expect(read("app/api/papers/[paperId]/intake/brief/route.ts")).toContain('.like("field_key", "stage1:%")');
  });
  it("round-trips text and attached file names", () => {
    const raw = serializeAssignmentDraft({ text: "Write 1200 words on a leader", files: ["sheet.pdf", "page2.png"] });
    expect(parseAssignmentDraft(raw)).toEqual({ text: "Write 1200 words on a leader", files: ["sheet.pdf", "page2.png"] });
    expect(serializeAssignmentDraft({ text: "  ", files: [] })).toBe("");
    expect(parseAssignmentDraft("")).toBeNull();
    expect(parseAssignmentDraft("plain old text")).toEqual({ text: "plain old text", files: [] });
    expect(emptyAssignmentDraft({ text: "", files: [] })).toBe(true);
  });
  it("the newer of the device and server copies wins", () => {
    const local = { text: serializeAssignmentDraft({ text: "newer", files: [] }), at: Date.parse("2026-11-28T10:00:00Z") };
    const server = { text: serializeAssignmentDraft({ text: "older", files: [] }), updatedAt: "2026-11-28T09:00:00Z" };
    expect(restoreAssignmentDraft(local, server)?.text).toBe("newer");
    expect(restoreAssignmentDraft(null, server)?.text).toBe("older");
    expect(restoreAssignmentDraft(null, null)).toBeNull();
  });
  it("files attached before the reload are named so they can be re-added", () => {
    expect(reattachNote([])).toBeNull();
    expect(reattachNote(["sheet.pdf"], true)).toBe("Before the page reloaded you'd attached sheet.pdf. Tap + to add it again; your text is still here.");
    expect(reattachNote(["a.pdf", "b.png", "c.png"])).toMatch(/a\.pdf, b\.png and 1 more\. Tap \+ to add them again\.$/);
  });
  it("the intake restores, autosaves and clears the box on Send", () => {
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("restoreAssignmentDraft(readLocalDraft(paperId, ASSIGNMENT_DRAFT_FIELD), server)");
    expect(intake).toContain("persistField(paperId, { fieldKey: ASSIGNMENT_DRAFT_FIELD, text })");
    expect(intake).toContain('persistField(paperId, { fieldKey: ASSIGNMENT_DRAFT_FIELD, text: "" })');
  });
  it("summary corrections in the confirm chat survive a refresh", () => {
    expect(CONFIRM_CHAT_FIELD.startsWith("stage1:")).toBe(false);
    const intake = read("components/stages/stage1/assignment-intake.tsx");
    expect(intake).toContain("fieldKey: CONFIRM_CHAT_FIELD");
    expect(intake).toContain("parseConfirmTurns");
  });
});
