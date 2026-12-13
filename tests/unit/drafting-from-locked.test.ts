import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  continueDraftTarget as continueDraftingHref,
  canShowContinueDraft as showContinueDrafting,
  pickDefaultSectionKey as defaultDraftSectionKey,
  orderConfirmedSections as draftingSectionOrder,
} from "@/lib/drafting/resume-beat";
import { clientSafeDraftPayload, ghostDraftFromLocked, sectionIntentsCovered } from "@/lib/drafting/ghost-structure";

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
    expect(href).toBe("/app/papers/pid/chat?mode=coach&section=body2");
    expect(
      continueDraftingHref("pid", {
        sections,
        drafts: {},
        resume: { stage: 5, sectionKey: "end" },
      }),
    ).toBe("/app/papers/pid/chat?mode=coach&section=body1");
    const dash = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(dash).toContain("data-continue-drafting");
  });
});

describe("A2 drafting order", () => {
  it("opens body first, intro after bodies, conclusion last", () => {
    const order = draftingSectionOrder(sections).map((s) => s.key);
    expect(order).toEqual(["body1", "body2", "intro", "end"]);
    expect(defaultDraftSectionKey({ sections, drafts: {} })).toBe("body1");
    expect(defaultDraftSectionKey({ sections, drafts: { body1: "x", body2: "y" } })).toBe("intro");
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

describe("conclusion intent completion", () => {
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

  it("covers conclusion intents only when all intents are met", () => {
    const structure = ghostDraftFromLocked(dualEnd);
    const partial = "I restate the thesis clearly in my own words.";
    expect(sectionIntentsCovered(structure, "end", partial)).toBe(false);
    const full =
      "I restate the thesis clearly in my own words. Teenagers benefit from more sleep every school night.";
    expect(sectionIntentsCovered(structure, "end", full)).toBe(true);
  });

  it("covers conclusion intents for a fully paraphrased conclusion with enough sentences", () => {
    const structure = ghostDraftFromLocked(dualEnd);
    const paraphrased =
      "To wrap up, my main point still stands after everything above. Starting classes later would help adolescents rest properly.";
    expect(sectionIntentsCovered(structure, "end", paraphrased)).toBe(true);
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("data-flow-checks-link");
  });
});

describe("A5 ghost draft structure stays server-side", () => {
  it("builds intents and strips them from client payloads", () => {
    const structure = ghostDraftFromLocked(sections);
    expect(structure.sections.find((s) => s.sectionKey === "body1")?.intents[0]?.core).toMatch(/First body/i);
    const safe = clientSafeDraftPayload({ ok: true, lines: ["hi"], ghostStructure: structure, intents: structure });
    expect(safe).not.toHaveProperty("ghostStructure");
    expect(safe).not.toHaveProperty("intents");
  });
});