import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { assignmentPreferredExportChoice } from "@/lib/flow-checks/export-stage";
import {
  assignmentCitationStyle,
  formattingApplyFlags,
  formattingItemPlan,
  isLegacyFormattingComplete,
  needsFormattingOptInPrompts,
  resolvedFormattingStyle,
  studentSavedSourceCount,
} from "@/lib/flow-checks/formatting-stage";
import type { FlowChecksProgress } from "@/lib/flow-checks/types";

export function flowFormattingContext(input: {
  progress: FlowChecksProgress;
  requirements: AssignmentRequirements | null;
  assignmentText: string;
  formattingRules: string[] | null;
  portalCitationStyle?: string | null;
}) {
  const assignmentStyle = assignmentCitationStyle(input.requirements, input.assignmentText);
  const style = resolvedFormattingStyle(input.progress, assignmentStyle, input.portalCitationStyle);
  const plan = formattingItemPlan({
    assignmentText: input.assignmentText,
    formattingRules: input.formattingRules,
    citationStyle: style,
    savedSourceCount: studentSavedSourceCount(input.requirements),
    optIns: input.progress.formattingStage?.optIns,
  });
  return {
    assignmentStyle,
    style,
    plan,
    apply: formattingApplyFlags(plan),
    needsOptIn: input.progress.finalPassDone ? needsFormattingOptInPrompts(plan) : false,
    hasFormattingStyle: Boolean(
      assignmentStyle ||
        input.progress.formattingStage?.style ||
        isLegacyFormattingComplete(input.progress),
    ),
    preferredExport: assignmentPreferredExportChoice(input.assignmentText, input.formattingRules),
    assignmentText: input.assignmentText,
    formattingRules: input.formattingRules,
  };
}