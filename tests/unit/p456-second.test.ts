import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sectionInFocusFor } from "@/lib/coach/continuous-progress";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// P2 #456, second pass. QA n=243 reused paper c63cc48a: the chat had already moved to the body, so the
// request carried section "two or three body paragraphs". The student said "The introduction is done."
// and Pau's input named the BODY as the current section, so she answered about the body being empty
// and never mentioned the intro. The section in focus should be the one the student is talking about.

const sec = (id: string, title: string, role: string, order: number, notes: string[] = []) => ({
  id, title, role, order, status: "open", prose: "", sentences: [],
  notes: notes.map((text, i) => ({ id: `${id}_n${i}`, text, addressed: false, tone: "idea", updatedAt: "", updatedBy: "pau" })),
  sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "pau",
});
const doc = {
  v: 1, paperId: "c63cc48a", version: 2, title: "Cell Phones in Classrooms", titleUpdatedBy: "pau",
  sections: [sec("intro", "intro with a thesis", "intro", 0, ["For my intro I want to say phones distract students and make it harder to focus in class."]), sec("body", "two or three body paragraphs", "body", 1), sec("conclusion", "conclusion", "conclusion", 2)],
  updatedAt: "", updatedBy: "pau",
} as unknown as SharedPaperDocument;
const turns = [{ who: "student" as const, text: "Should I use first person?", sectionKey: "two or three body paragraphs" }];

describe("#456: the section in focus is the one the student is talking about", () => {
  it("'The introduction is done.' while the chat sits on the body puts the intro in focus", () => {
    expect(sectionInFocusFor({ doc, turns, message: "The introduction is done.", sectionHint: "two or three body paragraphs" })?.id).toBe("intro");
  });
  it("a message that names no section keeps the chat's current section", () => {
    expect(sectionInFocusFor({ doc, turns, message: "Should I use first person?", sectionHint: "two or three body paragraphs" })?.id).toBe("body");
  });
  it("a stated move still wins", () => {
    expect(sectionInFocusFor({ doc, turns, message: "Next is the conclusion.", sectionHint: "intro" })?.id).toBe("conclusion");
  });
  it("the route uses it for the section Pau is told about", () => {
    expect(readFileSync("app/api/papers/[paperId]/coach/answer/route.ts", "utf8")).toContain("sectionInFocusFor(");
  });
});
