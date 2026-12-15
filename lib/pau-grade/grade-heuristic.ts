import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";
import { wordCount } from "@/lib/utils";
import { gradingBasisFromRequirements } from "@/lib/pau-grade/grading-basis";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { rollupSectionScores } from "@/lib/pau-grade/rollup";
import type { PauGradeSnapshot, PauGradeSectionResult } from "@/lib/pau-grade/types";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const MEETS_BAR = 85;

export function gradePaperHeuristic(input: {
  sections: { key: string; title: string; kind: string; status: string }[];
  drafts: Record<string, string | null | undefined>;
  sectionSentences?: Record<string, string[]>;
  requirements: AssignmentRequirements | null;
  thesis: string;
  sentences: LocatedSentence[];
  storyAngle: string;
}): PauGradeSnapshot {
  const { basis, rubricLines, goalLines } = gradingBasisFromRequirements(input.requirements);
  const usedExamples = new Set<string>();
  const sectionResults: PauGradeSectionResult[] = input.sections
    .filter((s) => s.status === "confirmed")
    .map((section, sectionIndex) => {
      const text = studentDraftText(input.drafts, section.key);
      const words = wordCount(text);
      if (!text.trim()) {
        const helpOnly =
          section.kind === "intro"
            ? "Open with your own scene or fact that sets up your main point — Pau won't draft it for you."
            : section.kind === "conclusion"
              ? "Look back at what you showed, then land why it matters in your own words."
              : "Name one claim for this section, then add a sentence that shows it with your own idea.";
        return {
          sectionKey: section.key,
          title: section.title,
          scorePercent: 0,
          note: "This section is empty (0%) until you add your own words.",
          meetsBar: false,
          helpOnly,
          improvementHint: improvementHintForSection({
            kind: section.kind,
            thesis: input.thesis,
            sentences: input.sentences,
            sectionIndex,
            usedExamples,
          }),
        };
      }
      let score = 55;
      if (words >= 40) score = 72;
      if (words >= 80) score = 82;
      if (words >= 120) score = 90;
      const meetsBar = score >= MEETS_BAR;
      const note = meetsBar
        ? "This section meets the bar for what you have so far."
        : "This section has a start; tighten how it supports the assignment goal in your own words.";
      const row: PauGradeSectionResult = {
        sectionKey: section.key,
        title: section.title,
        scorePercent: score,
        note,
        meetsBar,
      };
      if (!meetsBar) {
        row.improvementHint = improvementHintForSection({
          kind: section.kind,
          thesis: input.thesis,
          sentences: input.sentences,
          sectionIndex,
          usedExamples,
        });
      }
      return row;
    });

  const totalPercent = rollupSectionScores(sectionResults.map((s) => s.scorePercent));
  const reasoning = pauGradeOverallReasoning({
    modelReasoning:
      basis === "rubric"
        ? `Graded against the assignment rubric (${rubricLines.length} criteria). Total is the average of section scores on text you wrote.`
        : `Graded against your stated goals from intake. Total is the average of section scores on text you wrote.`,
    sections: sectionResults,
    drafts: input.drafts,
  });

  const base: PauGradeSnapshot = {
    v: 1,
    at: Date.now(),
    totalPercent,
    reasoning,
    basis,
    sections: sectionResults,
    gradeSource: "heuristic",
  };
  return enrichPauGradeSnapshot({
    snapshot: base,
    requirements: input.requirements,
    sections: input.sections,
    drafts: input.drafts,
    sectionSentences: input.sectionSentences,
  });
}