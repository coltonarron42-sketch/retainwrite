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

function fourRowWritingRubricRequirements() {
  const requirements = emptyRequirements();
  requirements.rubricCriteria = extractedField(
    [
      { name: "Thesis", weight: 25, notes: "Clear claim" },
      { name: "Evidence", weight: 25, notes: "Supports claim" },
      { name: "Organization", weight: 25, notes: "Flow" },
      { name: "Mechanics", weight: 25, notes: "Conventions" },
    ],
    0.9,
  );
  return requirements;
}

const QA_RUBRIC_ORG_GAP = "Some evidence, but transitions and depth are weaker.";
const QA_RUBRIC_CONCLUSION_NOTE = "Restates thesis.";

function signalStringsFromReport(report: ReturnType<typeof computeWritingSignals>): string[] {
  return [
    report.disclaimer,
    ...report.signals.flatMap((row) => [
      row.name,
      row.description,
      row.bandLabel,
      row.coachingQuestion,
      row.detail,
    ]),
  ];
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

  it("4-row rubric through enrichPauGradeSnapshot keeps works distinct from missing (#373 repro)", () => {
    const drafts = {
      intro: "Later school start times would help teenagers get enough sleep.",
      body1: "Research links sleep loss to weaker morning focus in class.",
      body2: "Pilot districts reported better attendance after shifting bells.",
      conclusion: "In summary  schools should adopt later starts for students.",
    };
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 68,
      reasoning: "qa373",
      basis: "rubric",
      sections: [
        {
          sectionKey: "intro",
          title: "Introduction",
          scorePercent: 82,
          note: "Clear thesis with a specific claim.",
          meetsBar: true,
        },
        {
          sectionKey: "body1",
          title: "Body 1",
          scorePercent: 74,
          note: "Uses a research-based example.",
          meetsBar: true,
        },
        {
          sectionKey: "body2",
          title: "Body 2",
          scorePercent: 70,
          note: QA_RUBRIC_ORG_GAP,
          meetsBar: false,
        },
        {
          sectionKey: "conclusion",
          title: "Conclusion",
          scorePercent: 60,
          note: QA_RUBRIC_CONCLUSION_NOTE,
          meetsBar: false,
        },
      ],
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements: fourRowWritingRubricRequirements(),
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body 1", status: "confirmed" },
        { key: "body2", title: "Body 2", status: "confirmed" },
        { key: "conclusion", title: "Conclusion", status: "confirmed" },
      ],
      drafts,
    });
    expect(enriched.criteria?.map((row) => row.name)).toEqual([
      "Thesis",
      "Evidence",
      "Organization",
      "Mechanics",
    ]);

    for (const row of enriched.criteria ?? []) {
      if (!row.missing.trim()) continue;
      expect(normalize(row.works)).not.toBe(normalize(row.missing));
      expect(worksOverlapsMissing(row.works, row.missing)).toBe(false);
    }

    const organization = enriched.criteria?.find((row) => row.name === "Organization");
    expect(organization?.works).not.toContain(QA_RUBRIC_ORG_GAP);

    const mechanics = enriched.criteria?.find((row) => row.name === "Mechanics");
    expect(mechanics?.missing).toMatch(/Mechanics:|read clean/i);
    expect(mechanics?.missing).not.toContain(QA_RUBRIC_CONCLUSION_NOTE);
    expect(mechanics?.works).not.toContain(QA_RUBRIC_CONCLUSION_NOTE);
    const missingQuote = mechanics?.missing.match(/"([^"]+)"/)?.[1];
    if (missingQuote) {
      const draftCorpus = Object.values(drafts).join("\n");
      expect(draftCorpus.includes(missingQuote) || draftCorpus.replace(/\s+/g, " ").includes(missingQuote)).toBe(
        true,
      );
    }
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

  it("writing signal strings and email HTML avoid machine-like wording", () => {
    const samples = [
      Array.from({ length: 12 }, () => `${"word ".repeat(11).trim()} here.`).join(" "),
      "In today's fast-paced world schools must navigate the complexities of teen sleep. ".repeat(6),
    ];
    for (const draft of samples) {
      const strings = signalStringsFromReport(computeWritingSignals(draft));
      for (const text of strings) {
        expect(text).not.toMatch(/machine-like/i);
      }
    }
    const signalSource = readFileSync("lib/ai-checker/writing-signals.ts", "utf8");
    expect(signalSource).not.toMatch(/machine-like/i);
    const emailHtml = readFileSync("lib/ai-checker/report-email-html.ts", "utf8");
    expect(emailHtml).not.toMatch(/machine-like/i);
  });

  it("email send button shows a hint when email is invalid", () => {
    const ui = readFileSync("components/ai-checker/ai-checker-email-report.tsx", "utf8");
    expect(ui).toContain("data-ai-checker-email-send-hint");
    expect(ui).toContain("Enter a valid email to send");
  });

  it("#370 locks resend after success and echoes the recipient address", () => {
    const ui = readFileSync("components/ai-checker/ai-checker-email-report.tsx", "utf8");
    expect(ui).toContain("setSentTo");
    expect(ui).toContain("Sent to ${emailTrimmed}");
    expect(ui).toContain("sendLocked");
  });
});

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}