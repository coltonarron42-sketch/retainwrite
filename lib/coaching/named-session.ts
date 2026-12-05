// A student-named section list, saved as the loop session. Not assignment-card facts.

import { offersLeadsByDefault, rubricTextRequiresSources } from "@/lib/coaching/leadPolicy";
import { extractLesson, assignSectionModes } from "@/lib/coaching/lesson";
import { namedSectionsAck, UNNAMED_SECTIONS_TEACH } from "@/lib/coaching/namedSections";
import { assignmentSections } from "@/lib/stage1/assignment-sections";

type NamedLoopLine = { k: string; who: "pau" | "you" | "pick"; text: string };

/** Session JSON for titles the student named. The sheet's section list stays empty. */
export function sessionForNamedTitles(input: { assignmentText: string; titles: string[]; utterance: string }) {
  const assignmentText = input.assignmentText.trim();
  const extraction = extractLesson(assignmentText);
  const plan = assignmentSections({ sheetText: assignmentText, namedByStudent: input.titles });
  const concept = extraction.lesson.concepts[0]?.term ?? null;
  const seeds = plan.map((section) => ({
    key: section.key,
    title: section.title,
    needs:
      section.kind === "body" && extraction.promptType === "mixed" ? "A time you used the idea" : section.needs,
    kind: section.kind,
    concept: section.kind === "intro" || section.kind === "conclusion" ? null : concept,
  }));
  const sections = assignSectionModes(extraction.promptType, seeds).map((section) => ({
    ...section,
    rubricRef: "lesson_concept",
    teachStatus: section.mode === "memory" || section.concept ? null : "not_applicable",
    teachAspect: null,
    ideas: [] as string[],
    loopStep: "probe" as const,
    status: "open" as const,
    searchStatus: offersLeadsByDefault({
      kind: section.kind,
      mode: section.mode,
      rubricRequiresSources: rubricTextRequiresSources(assignmentText),
    })
      ? ("required" as const)
      : ("not_needed" as const),
    chosenLead: null,
    logic: null,
    logicRevealed: false,
    continued: false,
  }));
  const titles = sections.map((section) => section.title);
  const transcript: NamedLoopLine[] = [
    { k: "plan", who: "pau", text: UNNAMED_SECTIONS_TEACH },
    { k: "plan", who: "you", text: input.utterance },
    { k: sections[0]?.key ?? "plan", who: "pau", text: namedSectionsAck(titles) },
  ];
  return {
    assignmentText,
    extraction,
    sections,
    activeIndex: 0,
    hiddenTriggers: [] as string[],
    triggerRefresh: 0,
    activeTrigger: null,
    safetyNote: "",
    answers: [] as unknown[],
    draft: "",
    nudgeKept: false,
    nudgeRework: false,
    events: [`prompt_type_classified:${extraction.promptType}`],
    shownAiLeads: [] as string[],
    roadmapConfirmed: false,
    lookAheadIndex: null,
    transcript,
  };
}

/** Titles saved on the loop session. The session itself stays free of card fields. */
export function namedTitlesFromSession(session: unknown): string[] {
  if (!session || typeof session !== "object") return [];
  const sections = (session as { sections?: unknown }).sections;
  if (!Array.isArray(sections)) return [];
  const titles: string[] = [];
  for (const item of sections) {
    if (!item || typeof item !== "object") continue;
    const title = String((item as { title?: unknown }).title ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (title) titles.push(title);
  }
  return titles;
}

/**
 * Sections for the Stage 1 card after a reload. The sheet's own list wins.
 * Otherwise the titles are the ones already saved on loop_session.
 */
export function namedSectionsForCard(input: {
  sheetText?: string | null;
  structural?: string[] | null;
  sessionJson?: string | null;
}): string[] {
  const fromSheet = assignmentSections({
    sheetText: input.sheetText ?? "",
    structuralRequirements: input.structural ?? null,
  });
  if (fromSheet.length) return [];
  if (!input.sessionJson) return [];
  try {
    return namedTitlesFromSession(JSON.parse(input.sessionJson));
  } catch {
    return [];
  }
}

/** A section list the student typed, not a normal sentence. One short name counts. */
export function utteranceNamesSections(text: string, titles: string[]): boolean {
  if (!titles.length) return false;
  if (titles.length >= 2) return true;
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 6 && !/[.?!]/.test(text.trim().slice(0, -1));
}
