// SOP: coaching only, never generate submission text

import {
  citationCountGapMessage,
  confirmedSourceMatch,
  sourceBodyForReading,
  countDistinctSourcesCited,
  countInTextCitations,
  draftCitationCoachMessage,
  passageSnippetFromSource,
  requiredInTextCitationMinimum,
  requiredSourceCountMinimum,
  sectionTracksSourcesWithoutCitations,
  sentenceHasMlaCitation,
  sourceCountGapMessage,
} from "@/lib/coaching/citation-coaching";
import {
  resolveReadingForSentence,
  sentenceAttributesSourceAuthor,
  shouldSkipCitation,
} from "@/lib/flow-checks/citation-claims";
import type { SavedReading } from "@/lib/flow-checks/formatting";
import { sentenceHasParentheticalCitation } from "@/lib/flow-checks/formatting";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";
import type { AssignmentRequirements } from "@/lib/assignment/schema";

const MAX_CLAIM_FLAGS = 6;

export function buildCitationCoachingFlags(input: {
  sentences: LocatedSentence[];
  paperText: string;
  readings: SavedReading[];
  sourceTexts: Map<string, string>;
  citationStyle: string | null;
  requirements: AssignmentRequirements | null;
  assignmentText?: string;
  intakeChecksByUrl?: Record<string, { url: string; cacheTitle: string }>;
}): FlowFlag[] {
  const flags: FlowFlag[] = [];
  const anchor = input.sentences[0];
  const citeRequired = requiredInTextCitationMinimum(input.requirements, input.assignmentText ?? "");
  if (citeRequired && anchor) {
    const found = countInTextCitations(input.paperText, input.citationStyle);
    if (found < citeRequired) {
      const msg = citationCountGapMessage(citeRequired, found);
      if (msg) {
        flags.push({
          id: `citation_count:paper:citations`,
          type: "citation_count",
          sectionKey: anchor.sectionKey,
          sentenceIndex: anchor.sentenceIndex,
          reason: msg,
          conceptExample: "You can add citations as you revise — want help matching the rubric count?",
        });
      }
    }
  } else {
    const sourceRequired = requiredSourceCountMinimum(input.requirements);
    if (sourceRequired && anchor) {
      const found = countDistinctSourcesCited(input.paperText, input.readings, input.citationStyle);
      if (found < sourceRequired) {
        const msg = sourceCountGapMessage(sourceRequired, found);
        if (msg) {
          flags.push({
            id: `citation_count:paper:sources`,
            type: "citation_count",
            sectionKey: anchor.sectionKey,
            sentenceIndex: anchor.sentenceIndex,
            reason: msg,
            conceptExample: "Each new source usually shows up where you use its ideas — want help?",
          });
        }
      }
    }
  }

  const sectionText = new Map<string, string>();
  for (const row of input.sentences) {
    sectionText.set(row.sectionKey, `${sectionText.get(row.sectionKey) ?? ""} ${row.text}`.trim());
  }

  let claimFlags = 0;
  let carry: ReturnType<typeof resolveReadingForSentence>["carry"] = null;
  const paperText = input.paperText;
  const seenClaimSentences = new Set<string>();
  for (const row of input.sentences) {
    if (claimFlags >= MAX_CLAIM_FLAGS) break;
    const sentence = row.text.replace(/\s+/g, " ").trim();
    if (
      !sentence ||
      sentenceHasParentheticalCitation(sentence) ||
      sentenceHasMlaCitation(sentence, input.citationStyle) ||
      shouldSkipCitation(sentence) ||
      sentenceAttributesSourceAuthor(sentence, input.readings)
    ) {
      continue;
    }
    const next = input.sentences.find(
      (s) => s.sectionKey === row.sectionKey && s.sentenceIndex === row.sentenceIndex + 1,
    );
    const resolved = resolveReadingForSentence({
      sentence,
      readings: input.readings,
      carry,
      sourceTexts: input.sourceTexts,
      sentenceIndex: row.sentenceIndex,
      sectionKey: row.sectionKey,
      paperText,
      nextSentence: next?.text ?? "",
    });
    carry = resolved.carry;
    if (
      resolved.reading &&
      !resolved.uncertain &&
      confirmedSourceMatch(sentence, resolved.reading, input.sourceTexts, input.readings)
    ) {
      const coach = draftCitationCoachMessage({
        sentence,
        readings: input.readings,
        sourceTexts: input.sourceTexts,
        citationStyle: input.citationStyle,
        paperText,
        intakeChecksByUrl: input.intakeChecksByUrl,
      });
      if (!coach) continue;
      const claimSentenceKey = `${row.sectionKey}:${sentence.toLowerCase()}`;
      if (seenClaimSentences.has(claimSentenceKey)) continue;
      seenClaimSentences.add(claimSentenceKey);
      const body = sourceBodyForReading(resolved.reading, input.sourceTexts);
      const snippet = body ? passageSnippetFromSource(sentence, body) : null;
      flags.push({
        id: `citation_claim:${row.sectionKey}:${row.sentenceIndex}`,
        type: "citation_claim",
        sectionKey: row.sectionKey,
        sentenceIndex: row.sentenceIndex,
        reason: coach.split(" Want ")[0]!.trim(),
        conceptExample: snippet ? `"${snippet}"` : coach.includes("Want help") ? "Want help locating a passage?" : undefined,
      });
      claimFlags += 1;
    }
  }

  const sectionsWithSentenceClaim = new Set(
    flags
      .filter((f) => f.type === "citation_claim" && !f.id.startsWith("citation_claim:section:"))
      .map((f) => f.sectionKey),
  );
  for (const [sectionKey, text] of sectionText) {
    if (sectionsWithSentenceClaim.has(sectionKey)) continue;
    if (!sectionTracksSourcesWithoutCitations(text, input.sourceTexts, input.citationStyle)) continue;
    const first = input.sentences.find((row) => row.sectionKey === sectionKey);
    if (!first) continue;
    flags.push({
      id: `citation_claim:section:${sectionKey}`,
      type: "citation_claim",
      sectionKey: first.sectionKey,
      sentenceIndex: first.sentenceIndex,
      reason:
        "This section follows your reference material pretty closely, but I do not see citations here yet. Want help finding a passage you can cite?",
      conceptExample: undefined,
    });
    break;
  }

  return flags;
}