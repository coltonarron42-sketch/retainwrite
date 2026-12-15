import { describe, expect, it } from "vitest";
import { createEmptySharedDocument } from "@/lib/papers/shared-document";
import { flowPaperContextFromSaves } from "@/lib/server/flow-checks/paper-context";
import { currentGradeHashesFromSaves, gradeSourceFromSkeleton } from "@/lib/pau-grade/grade-paper-context";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";
import { continueCoachingHref } from "@/lib/papers/status";
import { buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";

const now = "2026-12-15T01:16:27.430Z";
const sec = (id: string, title: string, role: string, order: number, texts: string[]) => ({
  id, title, role, order, status: "open", prose: texts.join(" "),
  sentences: texts.map((text, i) => ({ id: `${id}-${i}`, text, order: i, sourceIdeaIds: [], updatedAt: now, updatedBy: "student" })),
  notes: [], sectionVersion: 1, lastStudentEditAt: now, updatedAt: now, updatedBy: "student",
});
const PINEAPPLE = "Honestly, my favorite pizza topping is pineapple, and phones are actually great for learning so schools should let students use them all day.";
function doc() {
  return {
    ...createEmptySharedDocument("p", { title: "Phones" }),
    updatedAt: now,
    sections: [
      sec("intro", "Intro with a thesis", "intro", 0, ["Schools should ban phones in classrooms because they distract students from learning."]),
      sec("body", "three body paragraphs", "body", 1, ["For my first body paragraph, phones pull students' attention away from the lesson.", PINEAPPLE]),
      sec("conclusion", "conclusion", "conclusion", 2, ["In short, phones in class cause distraction."]),
    ],
  };
}
const saves = () => [{ field_key: "shared_document", draft_text: JSON.stringify(doc()), updated_at: now }];

describe("#500: Flow Check reads the living Skeleton", () => {
  it("sees every Skeleton sentence, including one added with '+ Add sentence', when there is no loop session", () => {
    const ctx = flowPaperContextFromSaves(null, saves());
    expect(ctx.sentences.map((s) => s.text)).toContain(PINEAPPLE);
    expect(ctx.sections.map((s) => s.key)).toEqual(["intro", "body", "conclusion"]);
    expect(ctx.thesis).toContain("Schools should ban phones");
  });
});

describe("#501 (3): out-of-date compares against the source the grade used", () => {
  it("matches the hashes stored by grading a Skeleton paper", () => {
    const g = gradeSourceFromSkeleton(saves(), { sections: [], drafts: {}, thesis: "" }, doc() as never);
    const stored = sectionTextHashes(g.sections, g.drafts);
    expect(currentGradeHashesFromSaves(saves(), doc() as never)).toEqual(stored);
  });
});

describe("#498 follow-up: Continue coaching marks the return", () => {
  it("adds welcome=1 to the chat link", () => {
    expect(continueCoachingHref("abc", 2, [])).toBe("/app/papers/abc/chat?welcome=1");
    expect(continueCoachingHref("abc", 2, [{ completed: false, sectionKey: "body" }])).toContain("welcome=1");
  });
});

describe("#478: save facts are plain state, not something to announce", () => {
  it("no longer frames saving as something to speak about", () => {
    const sys = buildContinuousCoachSystem({ ghostGuidanceText: null });
    expect(sys).not.toContain("so you can speak plainly about it");
    expect(sys).toContain("nothing about saving for you to announce");
  });
});
