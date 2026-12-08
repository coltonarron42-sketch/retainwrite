import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements } from "@/lib/assignment/schema";
import {
  hintIsImperativeInstruction,
  hintSentenceInvalid,
  sanitizeCoachingExample,
} from "@/lib/flow-checks/coaching-pattern";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { protectedPauGradeExamplesForSection } from "@/lib/pau-grade/protected-examples";
import { lookupModeledSectionRow } from "@/lib/pau-grade/resolve-modeled-section";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

const sections = [
  { key: "body1", title: "Body", kind: "body", status: "confirmed" },
  { key: "intro", title: "Intro", kind: "intro", status: "confirmed" },
];

describe("Pau grade polish #265–#267", () => {
  it("#265 rejects imperative improvement examples and sanitizes to off-topic sentences", () => {
    const conclusionAdvice =
      "Always restate the thesis in the conclusion and cite the concrete examples you gave earlier.";
    expect(hintIsImperativeInstruction(conclusionAdvice)).toBe(true);
    expect(hintSentenceInvalid(conclusionAdvice)).toBe(true);
    const conclusionHint = improvementHintForSection({
      kind: "conclusion",
      thesis: "Schools should start later.",
      sentences: [],
      modelExample: conclusionAdvice,
    });
    expect(conclusionHint.exampleSentence).not.toMatch(/^always\b/i);
    expect(conclusionHint.exampleSentence).toMatch(/[.!?]$/);

    const bad = "Imagine describing how schools could start later for teen sleep.";
    expect(hintIsImperativeInstruction(bad)).toBe(true);
    expect(hintSentenceInvalid(bad)).toBe(true);
    const sanitized = sanitizeCoachingExample("thesis_support", bad);
    expect(sanitized).not.toMatch(/^imagine/i);
    expect(sanitized).toMatch(/[.!?]$/);
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: ["Schools should start later."] })),
      drafts: { body1: "Teenagers need sleep because schools start early.", intro: "" },
    });
    const hint = improvementHintForSection({
      kind: "body",
      thesis: "Schools should start later.",
      sentences,
      modelExample: bad,
    });
    expect(hint.exampleSentence).not.toMatch(/^imagine/i);
  });

  it("#265 protected on-topic examples are passed to drafting paste guard", () => {
    const onTopic =
      "Teenagers need more sleep because schools start too early every morning for health.";
    const snap: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 50,
      reasoning: "r",
      basis: "student_goals",
      sections: [
        {
          sectionKey: "body1",
          title: "Body",
          scorePercent: 50,
          note: "n",
          meetsBar: false,
          improvementHint: {
            structureNote: "note",
            leadIn: "lead",
            exampleSentence: onTopic,
            exampleProtected: true,
          },
        },
      ],
    };
    expect(protectedPauGradeExamplesForSection(snap, "body1")).toEqual([onTopic]);
    const draftPage = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    expect(draftPage).toContain("loadCoachingPasteBlocklist");
    expect(draftPage).toContain("blockedCoachingExamples");
    const drafting = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(drafting).toContain("textMatchesCoachingExample");
    expect(drafting).toContain("data-draft-coaching-paste-block");
    expect(
      textMatchesCoachingExample(onTopic, protectedPauGradeExamplesForSection(snap, "body1")),
    ).toBe(true);
  });

  it("#266 empty sections score 0 with matching note", () => {
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: ["T"] })),
      drafts: { body1: "Some text here with enough words to count.", intro: "" },
    });
    const snap = gradePaperHeuristic({
      sections,
      drafts: { body1: "Some text here with enough words to count.", intro: "" },
      requirements: emptyRequirements(),
      thesis: "T",
      sentences,
      storyAngle: "",
    });
    const intro = snap.sections.find((row) => row.sectionKey === "intro");
    expect(intro?.scorePercent).toBe(0);
    expect(intro?.note).toMatch(/empty \(0%\)/i);
    expect(snap.reasoning).toMatch(/Your Intro is empty \(0%\)/i);
    expect(snap.gradeSource).toBe("heuristic");
  });

  it("#266 resolves modeled section rows by index when keys mismatch", () => {
    const rows = [{ sectionKey: "wrong-key", scorePercent: 88, note: "ok" }];
    const byKey = new Map(rows.map((row) => [row.sectionKey, row]));
    const lookup = lookupModeledSectionRow("body1", 0, rows, byKey);
    expect(lookup.matchedBy).toBe("index");
    expect(lookup.row?.scorePercent).toBe(88);
    const runGrade = readFileSync("lib/server/pau-grade/run-grade.ts", "utf8");
    expect(runGrade).toContain("[pau-grade] heuristic fallback");
    expect(runGrade).toContain("lookupModeledSectionRow");
  });

  it("#267 does not auto POST grade on mount", () => {
    const stage = readFileSync("components/stages/pau-grade/pau-grade-stage.tsx", "utf8");
    expect(stage).not.toContain("autoRan");
    expect(stage).not.toMatch(/phase === "empty"[\s\S]*regrade\(\)/);
    expect(stage).toContain("data-pau-grade-run");
    const dashboard = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(dashboard).toContain("data-paper-export");
    expect(dashboard).toContain("data-paper-grade-link");
  });
});