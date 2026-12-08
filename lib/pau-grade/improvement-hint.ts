import {
  COACHING_CONCEPT_LEAD_IN,
  coachingStructureNote,
  exampleOverlapsStudentTopic,
  hintSentenceInvalid,
  sanitizeCoachingExample,
} from "@/lib/flow-checks/coaching-pattern";
import { rotatedOffTopicExample } from "@/lib/pau-grade/example-rotation";
import type { FlowFlagType } from "@/lib/flow-checks/types";
import type { LocatedSentence } from "@/lib/flow-checks/types";
import type { PauGradeImprovementHint } from "@/lib/pau-grade/types";

function hintTypeForSectionKind(kind: string): FlowFlagType {
  if (kind === "intro") return "thesis_support";
  if (kind === "conclusion") return "logic_fit";
  return "thesis_support";
}

export function improvementHintForSection(input: {
  kind: string;
  thesis: string;
  sentences: LocatedSentence[];
  modelExample?: string | null;
  sectionIndex?: number;
  usedExamples?: Set<string>;
}): PauGradeImprovementHint {
  const type = hintTypeForSectionKind(input.kind);
  const trimmed = input.modelExample?.trim() ?? "";
  const used = input.usedExamples ?? new Set<string>();
  const index = input.sectionIndex ?? 0;
  const exampleSentence = !trimmed || hintSentenceInvalid(trimmed)
    ? rotatedOffTopicExample(type, index, used)
    : sanitizeCoachingExample(type, input.modelExample);
  if (!hintSentenceInvalid(exampleSentence)) used.add(exampleSentence);
  return {
    structureNote: coachingStructureNote(type),
    leadIn: COACHING_CONCEPT_LEAD_IN,
    exampleSentence,
    exampleProtected: exampleOverlapsStudentTopic(exampleSentence, input.thesis, input.sentences),
  };
}