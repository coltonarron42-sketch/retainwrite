import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTRO_FORMATS } from "@/lib/coaching/introFormats";
import { PARAGRAPH_SHAPES } from "@/lib/coaching/paragraphShapes";
import { flagsForSection } from "@/lib/drafting/readback";
import { continueCoachingHref } from "@/lib/papers/status";
import { studentPaperFromSaved } from "@/lib/papers/student-paper";
import { nextOpenSection, resumeCoachingIndex } from "@/lib/stages/resume-section";

const read = (path: string) => readFileSync(path, "utf8");

const sections = [
  { status: "confirmed" },
  { status: "open" },
  { status: "open" },
  { status: "open" },
];

describe("QA #112: Continue coaching resumes the first unfinished section", () => {
  it("a return that lands on a locked section opens the next one that needs attention", () => {
    expect(resumeCoachingIndex(sections, 0)).toBe(1);
    expect(resumeCoachingIndex(sections, 1)).toBe(1);
    expect(nextOpenSection(sections, 0)).toBe(1);
    expect(resumeCoachingIndex([{ status: "confirmed" }, { status: "confirmed" }], 0)).toBe(0);
  });

  it("the portal link names that section, and a typed move-on is not left on tap-a-choice", () => {
    const href = continueCoachingHref("paper-1", 2, [
      { completed: true, sectionKey: "intro" },
      { completed: false, sectionKey: "body" },
      { completed: false, sectionKey: "counter" },
    ]);
    expect(href).toBe("/app/papers/paper-1/chat?section=body&welcome=1");
    expect(continueCoachingHref("paper-1", 1, [])).toBe("/app/papers/paper-1/chat?welcome=1");
    const home = read("components/papers/paper-home.tsx");
    expect(home).toContain("continueCoachingHref");
    const chat = read("components/stages/loop/stance-chat.tsx");
    const jump = chat.indexOf('kind === "locked_in"');
    const hint = chat.indexOf("setHint(TAP_HINT)");
    expect(jump).toBeGreaterThan(0);
    expect(jump).toBeLessThan(hint);
    expect(chat).toContain("nextOpenSection");
    expect(read("components/stages/loop/coaching-loop.tsx")).toContain("resumeCoachingIndex");
  });
});

describe("draft copy stays on this section", () => {
  it("drops another section's idea and source gaps", () => {
    const flags = flagsForSection(
      [
        { kind: "gap", text: "body doesn't have an idea yet.", ideaId: "body", confidence: 0.8 },
        { kind: "gap", text: "body doesn't have a source yet.", ideaId: "body", confidence: 0.8 },
        { kind: "gap", text: "Introduction with thesis doesn't have a source yet.", ideaId: "intro", confidence: 0.8 },
      ],
      { key: "intro", title: "Introduction with thesis" },
    );
    expect(flags.map((flag) => flag.text)).toEqual(["Introduction with thesis doesn't have a source yet."]);
    expect(read("components/stages/drafting/drafting-stage.tsx")).toContain("flagsForSection");
  });
});

describe("status and title page", () => {
  it("status is only the work word, not the funding plan", () => {
    const dash = read("components/app/dashboard.tsx");
    const home = read("components/papers/paper-home.tsx");
    expect(dash).not.toContain("fundingLabel");
    expect(home).not.toContain("fundingLabel");
    expect(dash).not.toContain("Pack credit");
    expect(home).not.toContain("Unfunded");
  });

  it("title page uses stored facts and does not invent a name when the assignment requires one", () => {
    const named = studentPaperFromSaved({
      title: "should high schools start later in the morning?",
      studentName: "Ada Lovelace",
      course: "History 201",
      due: "December 8",
      citationStyle: "APA 7",
      assignmentText: "Include a title page.",
      sections: [{ key: "intro", title: "Introduction with thesis" }],
      drafts: {},
    });
    expect(named.titlePage).toBe(true);
    expect(named.title).toBe("should high schools start later in the morning?");
    expect(named.studentName).toBe("Ada Lovelace");
    expect(named.sections).toEqual([]);
    const unnamed = studentPaperFromSaved({
      title: "should high schools start later in the morning?",
      studentName: "  ",
      citationStyle: "APA 7",
      sections: [{ key: "intro", title: "Introduction with thesis" }],
      drafts: { intro: "" },
    });
    expect(unnamed.studentName).toBeNull();
    const mla = studentPaperFromSaved({
      title: "A paper",
      citationStyle: "MLA 9",
      sections: [{ key: "a", title: "A" }],
      drafts: { a: "My sentence." },
    });
    expect(mla.titlePage).toBe(false);
    expect(mla.sections).toEqual([{ key: "a", title: "A", text: "My sentence." }]);
  });
});

describe("Break it down for me", () => {
  it("shows structure, and does not write a sentence for the student", () => {
    const src = read("components/stages/drafting/drafting-stage.tsx");
    const click = src.slice(src.indexOf("Break it down for me") - 180, src.indexOf("Break it down for me"));
    expect(click).toContain('setShowShape(true)');
    expect(click).not.toMatch(/fetch\(|generate|write it/i);
    for (const formats of Object.values(INTRO_FORMATS)) {
      for (const format of formats) {
        expect(format.lines.split(/\s+/).length).toBeLessThan(20);
        expect(format.lines).not.toMatch(/\bI (think|believe|wrote|argue)\b/);
      }
    }
    for (const shape of Object.values(PARAGRAPH_SHAPES)) {
      expect(shape.line).not.toMatch(/\bI (think|believe|wrote|argue)\b/);
    }
  });
});
