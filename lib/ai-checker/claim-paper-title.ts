import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { paperTitleFromAssignmentSheet } from "@/lib/assignment/paper-title";

export function excerptForCheckerPaperTitle(draftText: string, maxWords = 8): string {
  const normalized = draftText.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  const words = normalized.split(/\s+/);
  const head = words.slice(0, maxWords).join(" ").replace(/[.,;:!?]+$/, "");
  if (head.length < 3) return "";
  return words.length > maxWords ? `${head}…` : head;
}

export function paperTitleForClaim(
  requirements: AssignmentRequirements,
  rubricText: string,
  draftText: string,
): string {
  const topic = (requirements.topic.value || requirements.promptQuestion.value || "").trim();
  const fromSheet = paperTitleFromAssignmentSheet(
    rubricText.trim() || draftText.slice(0, 4000),
    topic,
  );
  if (fromSheet) return fromSheet;
  if (topic) return topic;
  const excerpt = excerptForCheckerPaperTitle(draftText);
  return excerpt ? `Checker draft – ${excerpt}` : "Checker draft";
}