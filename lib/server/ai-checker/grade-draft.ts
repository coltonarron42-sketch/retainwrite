import "server-only";

import { AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE } from "@/lib/ai-checker/copy";
import { citationAuditCorpusForAiCheckerDraft } from "@/lib/ai-checker/citation-corpus";
import {
  requirementsFromAiCheckerRubric,
  rubricCriterionCount,
} from "@/lib/ai-checker/rubric-requirements";
import { splitAiCheckerDraft } from "@/lib/ai-checker/split-draft";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import { runCitationAudit } from "@/lib/pau-grade/citation-audit";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { snapshotWithSectionFingerprints } from "@/lib/pau-grade/section-texts";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { runPauGrade, type RunPauGradeOptions } from "@/lib/server/pau-grade/run-grade";
import { buildAiCheckerHandGradedFiles } from "@/lib/server/ai-checker/build-deliverable";
import { clientSafePauGradeSnapshot } from "@/lib/pau-grade/section-texts";

export type AiCheckerGradeResponse = {
  ok: true;
  snapshot: PauGradeSnapshot;
  rubricGradeNotice?: string;
  pdfBase64: string;
  docxBase64: string;
};

function thesisFromDraft(introText: string): string {
  const sentence = introText
    .replace(/\s+/g, " ")
    .trim()
    .match(/[^.!?]+[.!?]/);
  return sentence?.[0]?.trim() ?? introText.trim().slice(0, 200);
}

function storyAngleFromRequirements(topic: string | null | undefined, introText: string): string {
  const fromTopic = topic?.trim();
  if (fromTopic) return fromTopic;
  return introText.replace(/\s+/g, " ").trim().slice(0, 160);
}

export async function gradeAiCheckerDraft(input: {
  draftText: string;
  rubricText: string;
  runGrade?: typeof runPauGrade;
  runGradeOptions?: RunPauGradeOptions;
}): Promise<AiCheckerGradeResponse> {
  const { sections, drafts } = splitAiCheckerDraft(input.draftText);
  if (!sections.length) {
    throw new Error("draft_empty");
  }
  const requirements = await requirementsFromAiCheckerRubric(input.rubricText);
  const introKey = sections.find((s) => s.kind === "intro")?.key ?? sections[0]!.key;
  const introText = (drafts[introKey] ?? "").trim();
  const thesis = thesisFromDraft(introText);
  const storyAngle = storyAngleFromRequirements(requirements.topic?.value, introText);

  const gradeInput = {
    sections,
    drafts,
    requirements,
    thesis,
    storyAngle,
  };

  const runGrade = input.runGrade ?? runPauGrade;
  let snapshot: PauGradeSnapshot;
  try {
    snapshot = await runGrade(gradeInput, input.runGradeOptions);
  } catch {
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: [] })),
      drafts,
    });
    snapshot = gradePaperHeuristic({ ...gradeInput, sentences });
  }

  snapshot = enrichPauGradeSnapshot({
    snapshot,
    requirements,
    sections,
    drafts,
  });

  const sectionPaper = sections.map((section) => ({
    title: section.title,
    text: (drafts[section.key] ?? "").trim(),
  }));
  const citationCorpus = citationAuditCorpusForAiCheckerDraft(sectionPaper);
  snapshot = snapshotWithSectionFingerprints(
    {
      ...snapshot,
      citationAudit: runCitationAudit(citationCorpus),
    },
    sections,
    drafts,
  );

  let rubricGradeNotice: string | undefined;
  if (!input.rubricText.trim() || rubricCriterionCount(requirements) < 2) {
    rubricGradeNotice = AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE;
  }

  const assignmentCorpus = [input.rubricText.trim(), input.draftText.trim()].filter(Boolean).join("\n\n");
  const files = await buildAiCheckerHandGradedFiles({
    snapshot,
    sections,
    drafts,
    requirements,
    assignmentCorpus,
  });

  return {
    ok: true,
    snapshot: clientSafePauGradeSnapshot(snapshot),
    rubricGradeNotice,
    pdfBase64: files.pdfBase64,
    docxBase64: files.docxBase64,
  };
}