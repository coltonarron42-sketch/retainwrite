import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { reloadDraftBox } from "@/lib/papers/draft-box";
import { continueDraftingLabel, showContinueDrafting } from "@/lib/drafting/continue-draft";
import { showConclusionClosingOffer } from "@/lib/drafting/closing-offer";
import { ghostDraftFromLocked, sectionIntentsCovered } from "@/lib/drafting/ghost-structure";
import { readyForNextSectionLabel } from "@/lib/drafting/section-label";
import { bodySectionOrientation } from "@/lib/drafting/section-orientation";

const sections = [
  { key: "body1", title: "Body one", kind: "body", status: "confirmed" as const, ideas: ["Body locked idea."] },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const, ideas: ["Thesis locked."] },
  {
    key: "end",
    title: "Conclusion",
    kind: "conclusion",
    status: "confirmed" as const,
    ideas: ["Restate thesis.", "Sleep helps teens."],
    lockedNotes: ["Restate thesis.", "Sleep helps teens."],
  },
];

describe("drafting QA #242 per-section isolation", () => {
  it("reloads each section box from its own draft row, not another section", () => {
    const rows = [
      { fieldKey: "draft:body1", text: "Body-only sentence here." },
      { fieldKey: "draft:intro", text: "Intro-only sentence here." },
    ];
    expect(reloadDraftBox({ sectionKey: "intro", notesPrefill: "Thesis locked.", rows })).toBe("Intro-only sentence here.");
    expect(reloadDraftBox({ sectionKey: "body1", notesPrefill: "Body locked idea.", rows })).toBe("Body-only sentence here.");
  });

  it("does not count another section's sentences toward the conclusion closing offer", () => {
    const structure = ghostDraftFromLocked(sections);
    const bodyOnly = "Body-only sentence here.";
    expect(sectionIntentsCovered(structure, "end", bodyOnly)).toBe(false);
    expect(
      showConclusionClosingOffer({
        sectionKey: "end",
        kind: "conclusion",
        structure,
        sectionText: bodyOnly,
        suppressPrompts: false,
      }),
    ).toBe(false);
    const conclusionOnly = "First closing thought here. Second closing thought lands the point.";
    expect(
      showConclusionClosingOffer({
        sectionKey: "end",
        kind: "conclusion",
        structure,
        sectionText: conclusionOnly,
        suppressPrompts: false,
      }),
    ).toBe(true);
  });

  it("keeps the focus-section composer on saved draft, not notes prefill", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toMatch(/focusSection \? "" : lockedSeed \? "" : boxSeed/);
    expect(stage).toContain("draftWipKey(focusSection)");
  });
});

describe("drafting QA #244 paper home CTA", () => {
  it("shows Start or Continue drafting when the paper is Ready or Drafting", () => {
    expect(showContinueDrafting({ sections, drafts: {}, listStatus: "Ready" })).toBe(true);
    expect(showContinueDrafting({ sections, drafts: {}, listStatus: "Drafting" })).toBe(true);
    expect(showContinueDrafting({ sections, drafts: {}, listStatus: "Coaching" })).toBe(false);
    expect(showContinueDrafting({ sections, drafts: {}, listStatus: "Flow checks" })).toBe(true);
    expect(continueDraftingLabel({ sections, drafts: {}, resume: null })).toBe("Start drafting");
    expect(
      continueDraftingLabel({ sections, drafts: { body1: "x" }, resume: { stage: 5, sectionKey: "body1", screen: "drafting" } }),
    ).toBe("Continue drafting");
    expect(readFileSync("components/papers/paper-home.tsx", "utf8")).toContain("data-continue-drafting");
  });
});

describe("drafting QA #245 review section wording", () => {
  it("never labels a fourth section on a three-section plan", () => {
    const plan = [{ kind: "body" }, { kind: "body" }, { kind: "conclusion" }];
    expect(readyForNextSectionLabel(plan, 0)).toBe("Ready for section two?");
    expect(readyForNextSectionLabel(plan, 1)).toBe("Ready for your conclusion?");
    expect(readyForNextSectionLabel(plan, 2)).toBeNull();
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("readyForNextSectionLabel");
    expect(stage).toContain("whitespace-pre-wrap");
  });
});

describe("drafting QA #243 orientation copy", () => {
  it("does not show a raw Teach: label or splice the locked idea into coaching lines", () => {
    const lines = bodySectionOrientation({
      sectionTitle: "Body one",
      sectionIndex: 0,
      totalSections: 3,
      lockedIdea: "Teenagers need more sleep because school starts too early every morning.",
      suggestionCore: "Teenagers need more sleep",
      tone: "full",
    });
    const joined = lines.join("\n");
    expect(joined).not.toMatch(/Teach:/i);
    expect(joined).not.toContain("Teenagers need more sleep because school starts too early");
    expect(joined).toMatch(/your own words/i);
    expect(joined).not.toMatch(/^Example \(Example of/m);
  });
});