import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { gradeSourceFromSkeleton } from "@/lib/pau-grade/grade-paper-context";
import { detectMechanicsIssue, mechanicsIssueFromDraftTexts } from "@/lib/pau-grade/mechanics-draft-note";
import { buildPauGradeModelUserPrompt } from "@/lib/pau-grade/model-grade-prompt";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { WELCOME_BACK_SYSTEM, welcomeBackContext } from "@/lib/server/coach/welcome-back-greeting";
import { shouldFetchWelcomeBack } from "@/components/stages/chat/continuous-coach-chat";

const NOW = "2026-12-15T02:46:40.000Z";

function qa276Document(): SharedPaperDocument {
  const sent = (id: string, texts: string[]) =>
    texts.map((text, i) => ({
      id: `${id}-s${i}`,
      text,
      order: i,
      sourceIdeaIds: [],
      updatedAt: NOW,
      updatedBy: "student" as const,
    }));

  return {
    v: 1,
    paperId: "e26107f0-44cb-4fde-ab5c-0dce32382157",
    version: 11,
    title: "Whether Schools Should Start Later in the Morning",
    titleUpdatedBy: "pau",
    sections: [
      {
        id: "intro",
        title: "Introduction",
        role: "intro",
        order: 0,
        status: "open",
        prose:
          "Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely.",
        sentences: sent("intro", [
          "Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely.",
        ]),
        notes: [],
        sectionVersion: 2,
        lastStudentEditAt: NOW,
        updatedAt: NOW,
        updatedBy: "student",
      },
      {
        id: "body-1",
        title: "Body 1",
        role: "body",
        order: 1,
        status: "open",
        prose:
          "Teens need a lot more sleep than adults, but most high schoolers only get about six hours a night Pineapple pizza is the best food ever. When students are this tired, they can barely stay awake in first period.",
        sentences: sent("body-1", [
          "Teens need a lot more sleep than adults, but most high schoolers only get about six hours a night",
          "Pineapple pizza is the best food ever.",
          "When students are this tired, they can barely stay awake in first period.",
        ]),
        notes: [
          {
            id: "note_body-1_1",
            text: "Body 1 reason: teens need more sleep than adults and most high schoolers only get about 6 hours a night",
            addressed: false,
            tone: "idea",
            updatedAt: NOW,
            updatedBy: "pau",
          },
        ],
        sectionVersion: 5,
        lastStudentEditAt: NOW,
        updatedAt: NOW,
        updatedBy: "student",
      },
      {
        id: "body-2",
        title: "Body 2",
        role: "body",
        order: 2,
        status: "open",
        prose:
          "Rested students pay more attention and get better grades. Schools that moved to a later start saw test scores go up in first-period classes.",
        sentences: sent("body-2", [
          "Rested students pay more attention and get better grades.",
          "Schools that moved to a later start saw test scores go up in first-period classes.",
        ]),
        notes: [
          {
            id: "note_body-2_1",
            text: "Body 2 reason: rested kids pay attention and get better grades",
            addressed: false,
            tone: "idea",
            updatedAt: NOW,
            updatedBy: "pau",
          },
        ],
        sectionVersion: 4,
        lastStudentEditAt: NOW,
        updatedAt: NOW,
        updatedBy: "pau",
      },
      {
        id: "body-3",
        title: "Body 3",
        role: "body",
        order: 3,
        status: "open",
        prose:
          "Starting later means teens are not driving to school half asleep. That would keep more students safe on the roads every morning.",
        sentences: sent("body-3", [
          "Starting later means teens are not driving to school half asleep.",
          "That would keep more students safe on the roads every morning.",
        ]),
        notes: [
          {
            id: "note_body-3_1",
            text: "Body 3 reason: starting later is safer because fewer tired teens are driving in the dark",
            addressed: false,
            tone: "idea",
            updatedAt: NOW,
            updatedBy: "pau",
          },
        ],
        sectionVersion: 4,
        lastStudentEditAt: NOW,
        updatedAt: NOW,
        updatedBy: "pau",
      },
      {
        id: "conclusion",
        title: "Conclusion",
        role: "conclusion",
        order: 4,
        status: "open",
        prose:
          "In short, a later start helps teens sleep, learn, and stay safe. Schools should move the first bell to 9 a.m.",
        sentences: sent("conclusion", [
          "In short, a later start helps teens sleep, learn, and stay safe.",
          "Schools should move the first bell to 9 a.m.",
        ]),
        notes: [],
        sectionVersion: 3,
        lastStudentEditAt: NOW,
        updatedAt: NOW,
        updatedBy: "student",
      },
    ],
    updatedAt: NOW,
    updatedBy: "pau",
  };
}

describe("QA 276 #498 (1): welcome-back context puts current paper state first and drops stale chat contradictions", () => {
  it("lists section counts, Flow Check skipped count, and grade before the earlier conversation", () => {
    const doc = qa276Document();
    const ctx = welcomeBackContext({
      document: doc,
      turns: [
        {
          who: "student",
          text: "I have to write a 5 paragraph argumentative essay, about 800 words, on whether schools should start later in the morning.",
        },
        {
          who: "pau",
          text: "Got it. Five-paragraph argumentative essay, roughly 800 words, on whether schools should start later.",
        },
        {
          who: "student",
          text: "my thesis: Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely.",
        },
        { who: "pau", text: "Got it—your thesis already lays out a clear position and three supporting points." },
        {
          who: "student",
          text: "Body 1 reason: teens need more sleep than adults and most high schoolers only get about 6 hours a night",
        },
        { who: "pau", text: "Got it—Body 1 is the “teens need more sleep” point." },
        { who: "student", text: "Body 2 reason: rested kids pay attention and get better grades" },
        { who: "pau", text: "Got it—Body 2 is the “better grades” point." },
        {
          who: "student",
          text: "Body 3 reason: starting later is safer because fewer tired teens are driving in the dark",
        },
        { who: "pau", text: "Got it—Body 3 is the “safer roads” point." },
        { who: "student", text: "Can we do a flow check on my draft?" },
        { who: "pau", text: "Sounds good, opening Flow Check on what you have." },
      ],
      since: {
        flowCheck: { at: 1797302841158, flags: 1, fixed: 0, skipped: 1 },
        grade: { at: 1797302856754, totalPercent: 60 },
      },
    });

    const stateIdx = ctx.indexOf("Current paper state");
    const introIdx = ctx.indexOf("- Introduction: 1 saved sentence");
    const body1Idx = ctx.indexOf("- Body 1: 3 saved sentences, 1 open idea note");
    const body2Idx = ctx.indexOf("- Body 2: 2 saved sentences, 1 open idea note");
    const body3Idx = ctx.indexOf("- Body 3: 2 saved sentences, 1 open idea note");
    const conclIdx = ctx.indexOf("- Conclusion: 2 saved sentences");
    const flowIdx = ctx.indexOf("1 flag (1 skipped)");
    const gradeIdx = ctx.indexOf("estimated 60%");
    const convIdx = ctx.indexOf("Earlier conversation");

    expect(stateIdx).toBeGreaterThanOrEqual(0);
    expect(introIdx).toBeGreaterThan(stateIdx);
    expect(body1Idx).toBeGreaterThan(introIdx);
    expect(body2Idx).toBeGreaterThan(body1Idx);
    expect(body3Idx).toBeGreaterThan(body2Idx);
    expect(conclIdx).toBeGreaterThan(body3Idx);
    expect(flowIdx).toBeGreaterThan(conclIdx);
    expect(gradeIdx).toBeGreaterThan(flowIdx);
    expect(convIdx).toBeGreaterThan(gradeIdx);

    // Stale chat turns that contradict the drafted body sections or Flow Check already having run are omitted.
    expect(ctx).not.toContain("opening Flow Check");
    expect(ctx).not.toContain("Got it—Body 1");
    expect(ctx).not.toContain("Got it—Body 2");
    expect(ctx).not.toContain("Got it—Body 3");
    // Non-contradicting earlier conversation stays after the current state.
    expect(ctx.slice(convIdx)).toContain("5 paragraph argumentative essay");
    expect(WELCOME_BACK_SYSTEM).toMatch(/in your own words/);
  });
});

describe("QA 276 #498 follow-up (2): Continue coaching greets on client navigation without regressing #492", () => {
  it("allows welcome back when ?welcome=1 is present even after the chat already mounted in this page", () => {
    expect(
      shouldFetchWelcomeBack({
        hasStudentTurn: true,
        freshPageLoad: false,
        startedInPage: false,
        seenInThisTab: true,
        viaContinue: true,
      }),
    ).toBe(true);
  });

  it("blocks welcome back on a quick reload in the same tab (#492) and on non-continue remounts", () => {
    expect(
      shouldFetchWelcomeBack({
        hasStudentTurn: true,
        freshPageLoad: true,
        startedInPage: false,
        seenInThisTab: true,
        viaContinue: false,
      }),
    ).toBe(false);
    expect(
      shouldFetchWelcomeBack({
        hasStudentTurn: true,
        freshPageLoad: false,
        startedInPage: false,
        seenInThisTab: false,
        viaContinue: false,
      }),
    ).toBe(false);
  });

  it("greets on a fresh tab with history and never greets before the student has spoken", () => {
    expect(
      shouldFetchWelcomeBack({
        hasStudentTurn: true,
        freshPageLoad: true,
        startedInPage: false,
        seenInThisTab: false,
        viaContinue: false,
      }),
    ).toBe(true);
    expect(
      shouldFetchWelcomeBack({
        hasStudentTurn: false,
        freshPageLoad: true,
        startedInPage: false,
        seenInThisTab: false,
        viaContinue: true,
      }),
    ).toBe(false);
  });

  it("reads ?welcome=1 before checking freshPageLoadRef in ContinuousCoachChat", () => {
    const src = readFileSync("components/stages/chat/continuous-coach-chat.tsx", "utf8");
    const welcomeRead = src.indexOf('get("welcome") === "1"');
    const guardCall = src.indexOf("shouldFetchWelcomeBack({");
    expect(welcomeRead).toBeGreaterThan(-1);
    expect(guardCall).toBeGreaterThan(welcomeRead);
  });
});

describe("QA 276 #510 (3): Pau's Grade keeps separate sentences, accurate Where, and right criterion mapping", () => {
  it("keeps unpunctuated Skeleton sentences separate in grader prompt and flattened list", () => {
    const doc = qa276Document();
    const source = gradeSourceFromSkeleton(
      [{ field_key: "shared_document", draft_text: JSON.stringify(doc) }],
      { sections: [], drafts: {}, thesis: "" },
      doc,
    );
    expect(source.sectionSentences?.["body-1"]).toEqual([
      "Teens need a lot more sleep than adults, but most high schoolers only get about six hours a night",
      "Pineapple pizza is the best food ever.",
      "When students are this tired, they can barely stay awake in first period.",
    ]);

    const prompt = buildPauGradeModelUserPrompt({
      sections: source.sections,
      drafts: source.drafts,
      sectionSentences: source.sectionSentences,
      thesis: source.thesis,
      storyAngle: "",
      basisText: "Student goals:\n- 5 paragraph argumentative essay",
    });
    expect(prompt).toContain("[body-1] Body 1 (SCORE THIS SECTION)");
    expect(prompt).toContain("3 sentences saved in this section:");
    expect(prompt).toContain(
      "1. Teens need a lot more sleep than adults, but most high schoolers only get about six hours a night",
    );
    expect(prompt).toContain("2. Pineapple pizza is the best food ever.");
    expect(prompt).toContain("3. When students are this tired, they can barely stay awake in first period.");
    expect(prompt).not.toContain("hours a night Pineapple pizza");

    const flat = flattenPaperSentences({
      sections: source.sections.map((s) => ({ ...s, ideas: [] })),
      drafts: source.drafts,
      sectionSentences: source.sectionSentences,
    });
    expect(flat.filter((s) => s.sectionKey === "body-1").map((s) => s.text)).toEqual(
      source.sectionSentences?.["body-1"],
    );
  });

  it("does not flag a serial verb-phrase list as a comma splice and attributes mechanics issues to their real section", () => {
    const thesisSentence =
      "Schools should start at 9 instead of 7:30 because teens need more sleep, get better grades, and can get to school more safely.";
    expect(detectMechanicsIssue(thesisSentence)).toBeNull();

    const unpunctuated =
      "Teens need a lot more sleep than adults, but most high schoolers only get about six hours a night";
    expect(detectMechanicsIssue(unpunctuated)).toMatch(/missing end punctuation/i);

    const introSplice = mechanicsIssueFromDraftTexts(
      {
        intro: "Schools should start later, teens need more sleep every night.",
        "body-3": "Starting later keeps drivers safer on the roads.",
      },
      {
        scorePercent: 70,
        sectionOrder: ["intro", "body-3"],
      },
    );
    expect(introSplice.sectionKey).toBe("intro");
    expect(introSplice.note).toMatch(/comma splice/i);
  });

  it("maps Thesis, Evidence, Organization, and Mechanics cleanly on e26107f0's paper and section notes", () => {
    const doc = qa276Document();
    const source = gradeSourceFromSkeleton(
      [{ field_key: "shared_document", draft_text: JSON.stringify(doc) }],
      { sections: [], drafts: {}, thesis: "" },
      doc,
    );
    const req = emptyRequirements();
    req.paperType = extractedField("argumentative essay", 0.9);
    req.structuralRequirements = extractedField(["5 paragraph"], 0.9);

    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1797302856754,
      totalPercent: 60,
      reasoning: "Scored each section on existing text.",
      basis: "student_goals",
      sections: [
        {
          sectionKey: "intro",
          title: "Introduction",
          scorePercent: 30,
          note: "Contains only the thesis statement; no introductory context or hook.",
          meetsBar: false,
        },
        {
          sectionKey: "body-1",
          title: "Body 1",
          scorePercent: 20,
          note: "First sentence addresses sleep needs but second sentence is completely unrelated to the topic.",
          meetsBar: false,
        },
        {
          sectionKey: "body-2",
          title: "Body 2",
          scorePercent: 80,
          note: "Both sentences directly support the grades claim with relevant evidence.",
          meetsBar: false,
        },
        {
          sectionKey: "body-3",
          title: "Body 3",
          scorePercent: 90,
          note: "Both sentences clearly support the safety claim with logical reasoning.",
          meetsBar: true,
        },
        {
          sectionKey: "conclusion",
          title: "Conclusion",
          scorePercent: 70,
          note: "Restates thesis and main points; concise but lacks a broader closing thought.",
          meetsBar: false,
        },
      ],
      gradeSource: "model",
    };

    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements: req,
      sections: source.sections,
      drafts: source.drafts,
      sectionSentences: source.sectionSentences,
    });

    const byName = new Map((enriched.criteria ?? []).map((c) => [c.name, c]));

    const thesis = byName.get("Thesis");
    expect(thesis).toBeDefined();
    expect(thesis!.where).toBe("Introduction");
    expect(thesis!.works).not.toContain("Conclusion");
    expect(thesis!.missing).toContain("no introductory context or hook");

    const evidence = byName.get("Evidence");
    expect(evidence).toBeDefined();
    expect(evidence!.works).toContain("Body 3 (90%)");
    expect(evidence!.missing).toContain("unrelated to the topic");
    expect(evidence!.where).toBe("Body 1");

    const org = byName.get("Organization");
    expect(org).toBeDefined();
    expect(org!.missing).not.toContain("relevant evidence");
    expect(org!.where).not.toBe("Body 2");
    expect(org!.where).toBe("Conclusion");
    expect(org!.missing).toContain("closing thought");

    const mechanics = byName.get("Mechanics");
    expect(mechanics).toBeDefined();
    expect(mechanics!.works).not.toContain("Pineapple pizza");
    expect(mechanics!.works).not.toContain("hours a night Pineapple");
    expect(mechanics!.missing).not.toMatch(/comma splice/i);
    expect(mechanics!.missing).toMatch(/missing end punctuation/i);
    expect(mechanics!.where).toBe("Body 1");
  });

  it("sets Mechanics Where to Introduction when a real mechanics issue is in Introduction", () => {
    const req = emptyRequirements();
    req.paperType = extractedField("argumentative essay", 0.9);
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 70,
      reasoning: "ok",
      basis: "student_goals",
      sections: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 70, note: "Clear claim.", meetsBar: false },
        { sectionKey: "body-1", title: "Body 1", scorePercent: 70, note: "Good evidence.", meetsBar: false },
        { sectionKey: "body-2", title: "Body 2", scorePercent: 70, note: "Good evidence.", meetsBar: false },
        { sectionKey: "body-3", title: "Body 3", scorePercent: 90, note: "Strong point.", meetsBar: true },
        { sectionKey: "conclusion", title: "Conclusion", scorePercent: 80, note: "Solid wrap.", meetsBar: false },
      ],
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements: req,
      sections: [
        { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" },
        { key: "body-1", title: "Body 1", kind: "body", status: "confirmed" },
        { key: "body-2", title: "Body 2", kind: "body", status: "confirmed" },
        { key: "body-3", title: "Body 3", kind: "body", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", kind: "conclusion", status: "confirmed" },
      ],
      drafts: {
        intro: "Schools should start later, teens need more sleep every night.",
        "body-1": "Sleep improves focus in morning classes.",
        "body-2": "Later starts raised test scores.",
        "body-3": "Rested teens drive more safely.",
        conclusion: "Moving the bell helps students thrive.",
      },
    });
    const mechanics = enriched.criteria?.find((c) => c.name === "Mechanics");
    expect(mechanics?.missing).toMatch(/comma splice/i);
    expect(mechanics?.where).toBe("Introduction");
  });
});
