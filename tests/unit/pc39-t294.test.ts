import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isOwnIdeaLead } from "@/lib/coaching/exampleLeads";
import { confirmedNotes } from "@/lib/coaching/locked-notes";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { LOGIC_STRONG_HEADLINE } from "@/lib/coaching/logicCheck";
import { labeledExample, wantsLabeledExample, wantsPaperWritten } from "@/lib/drafting/example-language";
import { planFromLockedSections } from "@/lib/drafting/locked-plan";
import { paperSectionsFromLoop } from "@/lib/skeleton/sections";
import { sectionLookAhead } from "@/lib/stages/section-lookahead";
import { stepAfterProbe as afterProbe } from "@/lib/chat/loop-steps";
import { buildStage1CoachingPlan } from "@/lib/stage1/coaching-plan";

const read = (path: string) => readFileSync(path, "utf8");

describe("t295 look-ahead", () => {
  const sections = [{ status: "open" }, { status: "open" }, { status: "open" }];
  it("a later section can be worked, and there is always a way back", () => {
    expect(sectionLookAhead(sections, 0, 1)).toBe("work");
    expect(sectionLookAhead(sections, 0, 2)).toBe("work");
    expect(sectionLookAhead([{ status: "confirmed" }, { status: "open" }, { status: "open" }], 1, 0)).toBe("work");
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).not.toContain("Finish the earlier section before writing ahead");
    expect(loop).not.toContain("Drafting locked");
    expect(read("components/stages/loop/stance-chat.tsx")).toContain("data-go-back");
  });
});

describe("drafting examples and locked ideas", () => {
  it("offers a labeled example and does not treat it as the student's sentence", () => {
    const example = labeledExample("body");
    expect(example.label).toMatch(/example/i);
    expect(wantsLabeledExample("show me an example of a transition")).toBe(true);
    expect(wantsPaperWritten("show me an example of a transition")).toBe(false);
    expect(wantsPaperWritten("write it for me")).toBe(true);
    const draft = read("components/stages/drafting/drafting-stage.tsx");
    expect(draft).toContain("data-labeled-example");
    expect(draft).toContain("setExample(labeledExample(current.kind))");
    expect(draft).not.toContain("setDraft(example");
    expect(draft).toContain("data-see-skeleton");
    expect(draft).not.toContain("Write at least ${current.minWords}");
  });

  it("uses the locked idea only, and a counterargument is a counter", () => {
    const plan = planFromLockedSections([
      { key: "body", title: "Body", kind: "body", status: "confirmed", ideas: ["old green sky", "Later bells help tired students learn."], lockedNotes: ["Later bells help tired students learn."] },
      { key: "counterargument", title: "Counterargument", kind: "counterargument", status: "confirmed", ideas: ["A fair objection is buses."] },
    ]);
    expect(plan[0]?.notes).toEqual(["Later bells help tired students learn."]);
    expect(plan[1]?.kind).toBe("counter");
    expect(plan[1]?.notes).toEqual(["A fair objection is buses."]);
  });
});

describe("QA #118 idea, warning, claim, skeleton", () => {
  it("a student's sentence is not a lead", () => {
    const idea = "Later start times help teens sleep and focus in first period.";
    expect(isOwnIdeaLead(idea, [idea])).toBe(true);
    expect(isOwnIdeaLead(`You wrote “${idea}” — what evidence would back this up?`, [idea])).toBe(true);
    expect(isOwnIdeaLead("What evidence would back up your point in your body?", [idea])).toBe(false);
    expect(afterProbe({ ideas: [], searchStatus: "required" }, idea, false).loopStep).toBe("confirm");
  });

  it("your notes and the decision line keep the locked sentence, including the comma clause", () => {
    const locked = "Early bells cut sleep short, so early bells fight sleep.";
    const rows = paperSectionsFromLoop([
      { key: "body", kind: "body", status: "confirmed", title: "Body", ideas: ["The sky is green and that proves the bell is early.", locked], lockedNotes: [locked] },
    ]);
    expect(rows[0]?.notes).toEqual([locked]);
    expect(decisionLineFromNotes([locked])).toBe(locked);
    expect(confirmedNotes(["old", locked])).toEqual([locked]);
  });

  it("a passed logic check clears the previous warning in the saved session", () => {
    const loop = read("components/stages/loop/coaching-loop.tsx");
    expect(loop).toContain("logic: null, logicRevealed: false as const, continued: false");
    expect(LOGIC_STRONG_HEADLINE).toBe("Hold up. This needs a fix before you move on.");
    expect(read("components/stages/loop/stance-chat.tsx")).toContain('kind === "logic_result"');
  });
});

describe("stage 1 gates and homepage", () => {
  it("a new paper still has an empty coaching plan", () => {
    expect(buildStage1CoachingPlan([])).toEqual([]);
    const complete = read("app/api/papers/[paperId]/intake/complete/route.ts");
    expect(complete).not.toContain("pctx.northstar === false && stance?.answerText.trim()");
    expect(read("app/api/papers/[paperId]/intake/story-pick/route.ts")).not.toContain("Write at least 15 words");
  });

  it("the homepage does not lead with writing every sentence", () => {
    const hero = read("components/marketing/home-hero.tsx");
    const editorial = read("components/marketing/home-editorial.tsx");
    const how = read("components/marketing/how-it-works.tsx");
    const layout = read("app/layout.tsx");
    for (const src of [hero, editorial, how, layout]) {
      expect(src).not.toMatch(/you write every sentence/i);
      expect(src).not.toMatch(/you own every sentence/i);
      expect(src).not.toMatch(/you write everything yourself/i);
    }
    expect(hero).toMatch(/We got you/);
  });
});
