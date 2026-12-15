import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { sessionForNamedTitles } from "@/lib/coaching/named-session";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { portalSections } from "@/lib/papers/load";
import { paperSectionsFromLoop } from "@/lib/skeleton/sections";
import { LOGIC_STRONG_DETAIL, LOGIC_STRONG_HEADLINE, logicCheckFromNotes } from "@/lib/coaching/logicCheck";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { continueCoachingHref } from "@/lib/papers/status";

const read = (path: string) => readFileSync(path, "utf8");
const SAID = "Introduction, and a response to the chapter's main argument.";

describe("QA #113: editing a locked section continues from that sentence", () => {
  it("keeps only the locked sentence, not an earlier rejected one", () => {
    const notes = ["The sky is green and that proves the point.", "Tired students learn less in the first hour."];
    expect(confirmedNotes(notes)).toEqual(["Tired students learn less in the first hour."]);
    const src = read("components/stages/drafting/drafting-stage.tsx");
    expect(src).toContain("confirmedNotes(row?.notes)");
    expect(src).toContain("draftBoxText(lockedSeed, savedContent)");
    expect(src).toMatch(/focusSection \? "" : lockedSeed \? "" : boxSeed/);
    expect(src).toContain('!(lockedSeed && flag.kind === "gap")');
    expect(src).toContain("!lockedSeed");
  });
});

describe("QA #110: named section saves keep the student's titles", () => {
  it("parses and reloads the student's exact section titles", () => {
    const plans = plansFromStudentSections(SAID);
    const session = sessionForNamedTitles({
      assignmentText: "History 201. Write a 2-page response paper in APA. Due December 8.",
      titles: plans.map((plan) => plan.title),
      utterance: SAID,
    });
    const loaded = portalSections(JSON.parse(JSON.stringify(session)));
    const open = paperSectionsFromLoop(
      loaded.sections.map((section) => ({
        key: section.key,
        kind: section.kind,
        status: "open",
        ideas: section.ideas,
        title: section.title,
      })),
    );
    expect(open.every((row) => row.needsAttention && !row.completed)).toBe(true);
    const done = paperSectionsFromLoop(
      loaded.sections.map((section) => ({
        key: section.key,
        kind: section.kind,
        status: "confirmed",
        ideas: ["Tired students learn less in the first hour."],
        title: section.title,
      })),
    );
    expect(done.every((row) => row.completed && !row.needsAttention)).toBe(true);
  });
});

describe("Continue coaching and the paper-page sentence", () => {
  it("resumes the unfinished section, and the intro line keeps the student's words", () => {
    const href = continueCoachingHref("paper-1", 2, [
      { completed: false, sectionKey: "intro" },
      { completed: false, sectionKey: "response" },
    ]);
    expect(href).toBe("/app/papers/paper-1/chat?section=intro&welcome=1");
    const said = "I think later bells help tired students learn.";
    expect(decisionLineFromNotes([said])).toBe(said);
    const rows = paperSectionsFromLoop([
      {
        key: "intro",
        kind: "intro",
        status: "confirmed",
        title: "Introduction",
        ideas: ["the sky is green and that proves it", said],
        lockedNotes: [said],
        skeletonSummary: "later bells help tired students learn. · 0 verified sources",
      },
    ]);
    expect(rows[0]?.decisionSummary).toBe(said);
    expect(rows[0]?.decisionSummary).not.toMatch(/^later bells/);
    expect(rows[0]?.completed).toBe(true);
  });
});

describe("QA #109 and the outline skip", () => {
  it("Skip for now is not a student control and outline chat is bypassed", () => {
    expect(read("components/stages/loop/outline-chat.tsx")).not.toContain("Skip for now");
    expect(read("components/stages/loop/stance-chat.tsx")).not.toContain("Skip for now");
    expect(read("components/stages/loop/coaching-loop.tsx")).not.toContain('router.push("/app")');
    expect(read("components/stages/loop/coaching-loop.tsx")).toContain("enterDraftingInChat()");
    expect(read("components/stages/loop/coaching-loop.tsx")).not.toContain("<OutlineChat");
  });
});

describe("one edit sentence and a short paper note", () => {

  it("a locked edit shows the sentence in the box and not as extra labels", () => {
    const src = read("components/stages/drafting/drafting-stage.tsx");
    expect(src).toContain("draftBoxText(lockedSeed, savedContent)");
    expect(src).toMatch(/focusSection \? "" : lockedSeed \? "" : boxSeed/);
    expect(src).toContain("idea && !lockedSeed");
    expect(src).toContain("!lockedSeed ?");
  });

  it("a short paper-related sentence is not blocked as too thin", () => {
    const note = "Overall the New Deal reshaped what Americans expect from government.";
    const result = logicCheckFromNotes({
      notes: note,
      assignmentText: "History 201. Write a response to the New Deal chapter.",
      rubricRef: "prompt",
      mode: "lesson",
      onPrompt: true,
    });
    expect(result.tier).toBe("pass");
    expect(result.reason).not.toMatch(/too thin/i);
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
    expect(LOGIC_STRONG_DETAIL).toBe("This claim doesn't hold up as written.");
  });
});
