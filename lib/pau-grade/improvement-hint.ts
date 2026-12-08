import {
  COACHING_CONCEPT_LEAD_IN,
  coachingStructureNote,
  exampleOverlapsStudentTopic,
  sanitizeCoachingExample,
} from "@/lib/flow-checks/coaching-pattern";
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
}): PauGradeImprovementHint {
  const type = hintTypeForSectionKind(input.kind);
  const exampleSentence = sanitizeCoachingExample(type, input.modelExample);
  return {
    structureNote: coachingStructureNote(type),
    leadIn: COACHING_CONCEPT_LEAD_IN,
    exampleSentence,
    exampleProtected: exampleOverlapsStudentTopic(exampleSentence, input.thesis, input.sentences),
  };
}