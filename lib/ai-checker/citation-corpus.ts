import type { CitationAuditBibliographyEntry } from "@/lib/pau-grade/citation-audit";
import { bodySectionsFromStudentPaper } from "@/lib/pau-grade/citation-audit";

const YEAR = /\b(19|20)\d{2}\b/;

function bibliographyEntriesFromLines(lines: string[]): CitationAuditBibliographyEntry[] {
  return lines.map((line) => {
    const year = line.match(YEAR)?.[0] ?? null;
    const authorMatch = line.match(/^([A-Z][A-Za-z.'-]+(?:,\s*[A-Z]\.)?(?:\s+(?:&|and)\s+[A-Z][A-Za-z.'-]+(?:,\s*[A-Z]\.)?)?)/);
    const literalAuthor = authorMatch?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    return {
      readingTitle: line.slice(0, 120),
      line,
      needsDetails: !literalAuthor,
      literalAuthor,
      literalYear: year,
    };
  });
}

export function citationAuditCorpusForAiCheckerDraft(
  sections: { title: string; text: string }[],
): { bodyTexts: string[]; bibliography: CitationAuditBibliographyEntry[] } {
  const { bodyTexts, bibliographyLines } = bodySectionsFromStudentPaper(sections);
  return {
    bodyTexts,
    bibliography: bibliographyEntriesFromLines(bibliographyLines),
  };
}