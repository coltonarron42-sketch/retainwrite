import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  continueDraftingHref,
  showContinueDrafting,
} from "@/lib/drafting/continue-draft";
import {
  CLOSING_OFFER_MESSAGE,
  addSomethingChoice,
  showConclusionClosingOffer,
  showFlowChecksLink,
} from "@/lib/drafting/closing-offer";
import { clientSafeDraftPayload, ghostDraftFromLocked, sectionIntentsCovered } from "@/lib/drafting/ghost-structure";
import { activeSentenceIndex } from "@/lib/drafting/sentence-beat";
import { bodySectionOrientation, orientationToneFromMessage } from "@/lib/drafting/section-orientation";
import {
  defaultDraftSectionKey,
  draftingComplete,
  draftingHappyPathKeys,
  draftingInProgress,
  draftingSectionOrder,
  introDraftUnlocked,
  planForDrafting,
  resumeAfterDraftSave,
  studentDraftText,
} from "@/lib/drafting/write-order";

const sections = [
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const, ideas: ["Thesis line."] },
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["First body idea."] },
  { key: "body2", title: "Body two", kind: "body", status: "confirmed" as const, ideas: ["Second body idea."] },
  { key: "end", title: "Conclusion", kind: "conclusion", status: "confirmed" as const, ideas: ["Wrap it up."] },
];

describe("A1 Continue drafting on My Papers", () => {
  it("shows a return path for Ready or Drafting papers with locked sections", () => {
    expect(
      showContinueDrafting({
        sections,
        drafts: {},
        listStatus: "Ready",
      }),
    ).toBe(true);
    expect(
      showContinueDrafting({
        sections,
        drafts: { body1: "A sentence." },
        hasDraftFlag: true,
        listStatus: "Drafting",
      }),
    ).toBe(true);
    const href = continueDraftingHref("pid", {
      sections,
      drafts: { body1: "Done." },
      resume: { stage: 2, sectionKey: "body2", screen: "drafting" },
    });
    expect(href).toBe("/app/papers/pid/draft?section=body2");
    expect(
      continueDraftingHref("pid", {
        sections,
        drafts: {},
        resume: { stage: 5, sectionKey: "end" },
      }),
    ).toBe("/app/papers/pid/draft?section=body1");
    const dash = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(dash).toContain("data-continue-drafting");
  });
});

describe("A2 drafting order", () => {
  it("opens body first, intro after bodies, conclusion last", () => {
    const order = draftingSectionOrder(sections).map((s) => s.key);
    expect(order).toEqual(["body1", "body2", "intro", "end"]);
    expect(defaultDraftSectionKey({ sections, drafts: {} })).toBe("body1");
    expect(introDraftUnlocked(sections, {})).toBe(false);
    expect(introDraftUnlocked(sections, { body1: "x", body2: "y" })).toBe(true);
    expect(defaultDraftSectionKey({ sections, drafts: { body1: "x", body2: "y" } })).toBe("intro");
    const plan = planForDrafting(sections);
    expect(plan[0]?.key).toBe("body1");
    expect(plan[plan.length - 1]?.key).toBe("end");
  });

  it("does not treat a single conclusion sentence as fully drafted", () => {
    const dualEnd = [
      ...sections.slice(0, 3),
      {
        key: "end",
        title: "Conclusion",
        kind: "conclusion",
        status: "confirmed" as const,
        ideas: ["Restate the thesis clearly.", "Teenagers benefit from more sleep."],
        lockedNotes: ["Restate the thesis clearly.", "Teenagers benefit from more sleep."],
      },
    ];
    const structure = ghostDraftFromLocked(dualEnd);
    expect(sectionIntentsCovered(structure, "end", "Only one sentence here.")).toBe(false);
    expect(
      resumeAfterDraftSave({
        sections: dualEnd,
        drafts: { body1: "First body idea written out.", body2: "Second body idea written out.", intro: "Thesis line expanded." },
        editing: { key: "end", text: "Only one sentence here." },
      }),
    ).toBe("drafting");
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    const saveStart = stage.indexOf("async function saveSentence()");
    const saveEnd = stage.indexOf("async function finishParagraph()");
    expect(stage.slice(saveStart, saveEnd)).not.toContain("/flow-checks");
  });
});

describe("A3 no lock or length gate on skeleton drafting", () => {
  it("does not require a Lock or paragraph-done control on Edit this section", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toMatch(/!focusSection \? \(/);
    expect(stage).toContain("data-check-flow");
    const saveStart = stage.indexOf("async function saveSentence()");
    const saveEnd = stage.indexOf("async function finishParagraph()");
    expect(stage.slice(saveStart, saveEnd)).not.toContain("goToFlowChecks");
  });
});

describe("conclusion intent completion and closing offer", () => {
  const dualEnd = [
    { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["First body idea."] },
    {
      key: "end",
      title: "Conclusion",
      kind: "conclusion",
      status: "confirmed" as const,
      ideas: ["Restate the thesis clearly.", "Teenagers benefit from more sleep."],
      lockedNotes: ["Restate the thesis clearly.", "Teenagers benefit from more sleep."],
    },
  ];

  it("shows the closing offer only when every conclusion intent is covered", () => {
    const structure = ghostDraftFromLocked(dualEnd);
    const partial = "I restate the thesis clearly in my own words.";
    expect(showConclusionClosingOffer({ sectionKey: "end", kind: "conclusion", structure, sectionText: partial, suppressPrompts: false })).toBe(
      false,
    );
    const full =
      "I restate the thesis clearly in my own words. Teenagers benefit from more sleep every school night.";
    expect(sectionIntentsCovered(structure, "end", full)).toBe(true);
    expect(showConclusionClosingOffer({ sectionKey: "end", kind: "conclusion", structure, sectionText: full, suppressPrompts: false })).toBe(
      true,
    );
    expect(CLOSING_OFFER_MESSAGE).toMatch(/check for flow/i);
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("data-draft-closing-offer");
  });

  it("Add something keeps drafting without auto flow navigation", () => {
    expect(addSomethingChoice()).toEqual({ screen: "drafting", suppressPrompts: true });
    const structure = ghostDraftFromLocked(dualEnd);
    const full =
      "I restate the thesis clearly in my own words. Teenagers benefit from more sleep every school night.";
    expect(
      showConclusionClosingOffer({ sectionKey: "end", kind: "conclusion", structure, sectionText: full, suppressPrompts: true }),
    ).toBe(false);
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("data-add-something");
  });

  it("shows the closing offer for a fully paraphrased conclusion with enough sentences", () => {
    const structure = ghostDraftFromLocked(dualEnd);
    const paraphrased =
      "To wrap up, my main point still stands after everything above. Starting classes later would help adolescents rest properly.";
    expect(sectionIntentsCovered(structure, "end", paraphrased)).toBe(true);
    expect(
      showConclusionClosingOffer({
        sectionKey: "end",
        kind: "conclusion",
        structure,
        sectionText: paraphrased,
        suppressPrompts: false,
      }),
    ).toBe(true);
  });

  it("shows a secondary flow-check link after Add something when sentence count is satisfied", () => {
    const structure = ghostDraftFromLocked(dualEnd);
    const paraphrased =
      "To wrap up, my main point still stands after everything above. Starting classes later would help adolescents rest properly.";
    expect(
      showFlowChecksLink({
        sectionKey: "end",
        kind: "conclusion",
        structure,
        sectionText: paraphrased,
        suppressPrompts: true,
      }),
    ).toBe(true);
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("data-flow-checks-link");
  });
});

describe("A4 Pau orientation", () => {
  it("teaches then asks, with example not equal to student text", () => {
    const lines = bodySectionOrientation({
      sectionTitle: "Body one",
      sectionIndex: 1,
      totalSections: 4,
      priorSectionTitle: "Body one",
      lockedIdea: "Teen sleep improves with a later bell.",
      priorSnippet: "Schools should start later.",
      tone: "full",
    });
    expect(lines.some((l) => /Write the next sentence/i.test(l))).toBe(true);
    expect(lines.some((l) => /Example/i.test(l))).toBe(true);
    expect(lines.filter((l) => /Example/i.test(l)).join(" ")).not.toContain("Schools should start later.");
    const short = bodySectionOrientation({
      sectionTitle: "Body one",
      sectionIndex: 0,
      totalSections: 3,
      lockedIdea: "Later bells help.",
      tone: "short",
    });
    expect(short.length).toBeLessThan(lines.length);
    expect(orientationToneFromMessage("less summary please")).toBe("short");
  });
});

describe("A5 ghost draft structure stays server-side", () => {
  it("builds intents and strips them from client payloads", () => {
    const structure = ghostDraftFromLocked(sections);
    expect(structure.sections.find((s) => s.sectionKey === "body1")?.intents[0]?.core).toMatch(/First body/i);
    const safe = clientSafeDraftPayload({ ok: true, lines: ["hi"], ghostStructure: structure, intents: structure });
    expect(safe).not.toHaveProperty("ghostStructure");
    expect(safe).not.toHaveProperty("intents");
    const route = readFileSync("app/api/papers/[paperId]/draft/orientation/route.ts", "utf8");
    expect(route).toContain("clientSafeDraftPayload");
    expect(route).toContain("ghostDraftFromLocked");
  });
});

describe("A6 sentence navigation", () => {
  it("stays on sentence one until it exists, then advances intents in order", () => {
    expect(activeSentenceIndex([], ["a", "b"]).index).toBe(0);
    expect(activeSentenceIndex(["First."], ["a", "b"]).index).toBe(1);
    expect(draftingInProgress(sections, { body1: "text" })).toBe(true);
  });
});

describe("happy path trace", () => {
  it("Ready → bodies → intro → conclusion intents covered (no auto flow redirect)", () => {
    const trace = draftingHappyPathKeys(sections);
    expect(trace.openFirst).toBe("body1");
    expect(trace.introAfterBodies).toBe(true);
    expect(trace.conclusionLast).toBe(true);
    const drafts: Record<string, string> = {
      body1: "My first body idea is spelled out here.",
      body2: "My second body idea is spelled out here.",
      intro: "Thesis line is spelled out here clearly.",
      end: "Wrap it up with a clear landing for the reader. That is why this point still matters today.",
    };
    expect(draftingComplete(sections, drafts)).toBe(true);
    expect(resumeAfterDraftSave({ sections, drafts: {}, editing: { key: "end", text: drafts.end! } })).toBe("drafting");
  });
});