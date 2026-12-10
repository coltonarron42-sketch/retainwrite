import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { buildCriterionAssessment, worksOverlapsMissing } from "@/lib/pau-grade/criterion-assessment";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { mechanicsNoteFromDraftTexts } from "@/lib/pau-grade/mechanics-draft-note";
import { computeWritingSignals } from "@/lib/ai-checker/writing-signals";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

function generalGoalsRequirements() {
  const requirements = emptyRequirements();
  requirements.promptQuestion = extractedField("General goals", 0.6, "ai-checker-general-goals");
  return requirements;
}

describe("AI checker QA #373 + P3s", () => {
  it("Organization What works is distinct from What's missing", () => {
    const sharedNote = "Transitions between paragraphs are thin and hard to follow.";
    const { criteria } = buildCriterionAssessment({
      requirements: generalGoalsRequirements(),
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body 1", status: "confirmed" },
        { key: "body2", title: "Body 2", status: "confirmed" },
      ],
      sectionResults: [
        {
          sectionKey: "body1",
          title: "Body 1",
          scorePercent: 58,
          note: sharedNote,
          meetsBar: false,
        },
        {
          sectionKey: "body2",
          title: "Body 2",
          scorePercent: 55,
          note: sharedNote,
          meetsBar: false,
        },
      ],
      openSectionTitles: [],
      drafts: {
        intro: "Thesis states the claim clearly for readers.",
        body1: "First point with some evidence.",
        body2: "Second point continues the argument.",
      },
    });
    const org = criteria.find((row) => row.name === "Organization");
    expect(org).toBeDefined();
    expect(normalize(org!.works)).not.toBe(normalize(org!.missing));
    expect(worksOverlapsMissing(org!.works, org!.missing)).toBe(false);
    expect(org!.works).toMatch(/separates ideas|landmarks|main idea/i);
  });

  it("Mechanics missing is a verbatim draft sentence or clean message; works does not repeat it", () => {
    const bad = "Schools should start later because  teens need more sleep every night.";
    const good = "Later start times help students focus during morning classes.";
    const drafts = { body1: `${bad} ${good}` };
    const missingDirect = mechanicsNoteFromDraftTexts(drafts);
    expect(missingDirect).toMatch(/extra spacing/);
    expect(missingDirect).toContain(`"${bad.trim()}"`);

    const { criteria } = buildCriterionAssessment({
      requirements: generalGoalsRequirements(),
      sections: [{ key: "body1", title: "Body 1", status: "confirmed" }],
      sectionResults: [
        {
          sectionKey: "body1",
          title: "Body 1",
          scorePercent: 60,
          note: `Mechanics: extra spacing in "${bad.trim()}"`,
          meetsBar: false,
        },
      ],
      openSectionTitles: [],
      drafts,
    });
    const mechanics = criteria.find((row) => row.name === "Mechanics");
    expect(mechanics?.missing).toBe(missingDirect);
    expect(mechanics?.works).toContain(`"${good.trim()}"`);
    expect(worksOverlapsMissing(mechanics!.works, mechanics!.missing)).toBe(false);
  });

  it("mechanics-draft-note is wired through enrichPauGradeSnapshot on the grade path", () => {
    const gradeDraft = readFileSync("lib/server/ai-checker/grade-draft.ts", "utf8");
    expect(gradeDraft).toContain("enrichPauGradeSnapshot");
    const enrich = readFileSync("lib/pau-grade/enrich-snapshot.ts", "utf8");
    expect(enrich).toContain("drafts: input.drafts");

    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 70,
      reasoning: "test",
      basis: "student_goals",
      sections: [
        {
          sectionKey: "body1",
          title: "Body 1",
          scorePercent: 65,
          note: "Old section note should not drive mechanics missing.",
          meetsBar: false,
        },
      ],
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements: generalGoalsRequirements(),
      sections: [{ key: "body1", title: "Body 1", status: "confirmed" }],
      drafts: { body1: "This line has  double spaces before the verb." },
    });
    const mechanics = enriched.criteria?.find((row) => row.name === "Mechanics");
    expect(mechanics?.missing).toMatch(/extra spacing/);
    expect(mechanics?.missing).toContain("double spaces");
    expect(mechanics?.missing).not.toContain("Old section note");
  });

  it("Burstiness detail avoids machine-like wording", () => {
    const sentence = `${"word ".repeat(11).trim()} here.`;
    const evenly = Array.from({ length: 12 }, () => sentence).join(" ");
    const report = computeWritingSignals(evenly);
    const burst = report.signals.find((row) => row.name === "Burstiness");
    expect(burst?.detail).not.toMatch(/machine-like/i);
    expect(burst?.detail).toMatch(/very even/i);
  });

  it("email send button shows a hint when email is invalid", () => {
    const ui = readFileSync("components/ai-checker/ai-checker-email-report.tsx", "utf8");
    expect(ui).toContain("data-ai-checker-email-send-hint");
    expect(ui).toContain("Enter a valid email to send");
  });
});

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}