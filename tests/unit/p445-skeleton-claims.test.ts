import { describe, expect, it } from "vitest";
import { groundSkeletonClaims } from "@/lib/coach/skeleton-claims";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Real turns from QA paper 248e56b1 (read-only copy): Pau claimed an earlier line that was never written.
const AT = "2026-12-14T05:00:00.000Z";
function doc(summarySentences: string[], notes: string[] = []): SharedPaperDocument {
  const mk = (id: string, title: string, sentences: string[], noteTexts: string[]) => ({
    id,
    title,
    role: "other",
    order: 0,
    status: "open",
    prose: "",
    sentences: sentences.map((text, i) => ({ id: `${id}-${i}`, text, order: i, sourceIdeaIds: [], updatedAt: AT, updatedBy: "student" })),
    notes: noteTexts.map((text, i) => ({ id: `${id}-n${i}`, text, updatedAt: AT, updatedBy: "pau" })),
    sectionVersion: 1,
    lastStudentEditAt: null,
    updatedAt: AT,
    updatedBy: "pau",
  });
  return {
    v: 1,
    paperId: "248e56b1",
    version: 3,
    title: null,
    titleUpdatedBy: null,
    updatedAt: AT,
    updatedBy: "pau",
    sections: [mk("summary", "summary paragraph of professional text", summarySentences, notes)],
  } as unknown as SharedPaperDocument;
}

const STUDENT = [
  "In \"Still Separate, Still Unequal,\" Jonathan Kozol argues that American schools have become segregated again even after Brown v. Board.",
  "He backs this up with visits to schools and talks with students and teachers.",
  "Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books.",
];
const MSG = "Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books.";

describe("P2 #440 grounding: Pau only describes what the Skeleton and chat actually hold", () => {
  const FALSE_CLAIM =
    "That detail fits the summary paragraph perfectly. You already gave the essay title and Kozol's full name in an earlier line, so this classroom scene can sit right next to them.";

  it("drops the sentence claiming an earlier title and full-name line that does not exist", () => {
    const out = groundSkeletonClaims({
      paras: [FALSE_CLAIM],
      doc: doc([MSG]),
      studentTexts: [...STUDENT, MSG],
    });
    const text = out.join(" ");
    expect(text).toContain("That detail fits the summary paragraph perfectly.");
    expect(text).not.toMatch(/earlier line/i);
    expect(text).not.toMatch(/full name/i);
  });

  it("keeps a claim about a line that is really there", () => {
    const paras = ["You already wrote that Kozol visited crowded classrooms with broken heaters, so the tone line can follow."];
    expect(groundSkeletonClaims({ paras, doc: doc([MSG]), studentTexts: STUDENT })).toEqual(paras);
  });

  it("keeps 'your draft already has the personal stories and the frustrated tone' when both are saved", () => {
    const paras = ["The assignment wants one clear claim. Your draft already has the personal stories and the frustrated tone, so the thesis just needs to tie them together."];
    const d = doc(["Kozol tells personal stories about kids.", "His tone is frustrated because almost nothing has changed."]);
    expect(groundSkeletonClaims({ paras, doc: d, studentTexts: [] })).toEqual(paras);
  });

  it("drops the same claim when neither the tone nor the stories were ever saved", () => {
    const paras = ["The assignment wants one clear claim. Your draft already has the personal stories and the frustrated tone, so the thesis just needs to tie them together."];
    const out = groundSkeletonClaims({ paras, doc: doc(["Kozol visited a school."]), studentTexts: ["I like the essay a lot."] });
    expect(out.join(" ")).not.toMatch(/already has/i);
    expect(out.join(" ")).toMatch(/assignment wants one clear claim/);
  });

  it("leaves replies without claims about the student's lines alone", () => {
    const paras = ["That line nails the tone part of the summary paragraph. It slots in right after the classroom detail you already have."];
    expect(groundSkeletonClaims({ paras, doc: doc([MSG]), studentTexts: STUDENT })).toEqual(paras);
  });

  it("returns an empty list when the whole reply was an unsupported claim", () => {
    const out = groundSkeletonClaims({
      paras: ["You already gave Kozol's full name and the exact essay title in an earlier line."],
      doc: doc([MSG]),
      studentTexts: STUDENT,
    });
    expect(out).toEqual([]);
  });
});
