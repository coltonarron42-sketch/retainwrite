import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssignmentSummaryCard } from "@/components/stages/stage1/assignment-summary-card";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { namedSectionsForCard, sessionForNamedTitles } from "@/lib/coaching/named-session";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";
import { lengthFromAnswer } from "@/lib/stage1/pau-pau";
import { NOT_STATED, summaryCardFacts } from "@/lib/stage1/summary-card";

describe("assignment card facts", () => {
  it("reads number words as length, including a page and one and a half", () => {
    const sheet = "Write about two pages, double spaced.";
    const parsed = parseAssignmentFallback(sheet);
    expect(parsed.length.value?.pagesMin).toBe(2);
    expect(parsed.length.value?.pagesMax).toBe(2);
    const facts = summaryCardFacts(parsed, sheet);
    expect(facts.length).toBe("2 pages");
    expect(facts.spacing).toBe("Double spaced");
    const html = renderToStaticMarkup(
      createElement(AssignmentSummaryCard, { requirements: parsed, sheetText: sheet, onConfirm: () => undefined }),
    );
    const length = html.slice(html.indexOf(">Length<"), html.indexOf(">Citation"));
    expect(length).toContain("2 pages");
    expect(length).not.toContain(NOT_STATED);
    expect(lengthFromAnswer("about two pages")?.pagesMin).toBe(2);
    expect(lengthFromAnswer("a page")?.pagesMin).toBe(1);
    expect(lengthFromAnswer("half a page")?.pagesMin).toBe(0.5);
    expect(lengthFromAnswer("one and a half pages")?.pagesMin).toBe(1.5);
    expect(lengthFromAnswer("twenty words")?.wordsMin).toBe(20);
    expect(lengthFromAnswer("eleven pages")?.pagesMin).toBe(11);
    expect(parseAssignmentFallback("It needs to be 2 pages.").length.value?.pagesMin).toBe(2);
  });

  it("records double spacing from the assignment", () => {
    const req = emptyRequirements();
    req.formattingRules = extractedField(["double spaced"], 0.7, "double spaced");
    const facts = summaryCardFacts(req, "Write 3 pages, double spaced, MLA.");
    expect(facts.spacing).toBe("Double spaced");
    const html = renderToStaticMarkup(
      createElement(AssignmentSummaryCard, { requirements: req, sheetText: "Write 3 pages, double spaced, MLA.", onConfirm: () => undefined }),
    );
    expect(html).toContain('data-assignment-spacing');
    expect(html).toContain("Double spaced");
  });

  it("replaces Not stated sections with the sections named in chat", () => {
    const req = emptyRequirements();
    const sheet = "Explain how the New Deal expanded federal power.";
    expect(summaryCardFacts(req, sheet).sections).toEqual([]);
    const named = ["Introduction", "Relief and the WPA", "Conclusion"];
    const facts = summaryCardFacts(req, sheet, named);
    expect(facts.sections.map((section) => section.title)).toEqual(named);
    const html = renderToStaticMarkup(
      createElement(AssignmentSummaryCard, {
        requirements: req,
        sheetText: sheet,
        namedSections: named,
        onConfirm: () => undefined,
      }),
    );
    expect(html).toContain("Relief and the WPA");
    const sections = html.slice(html.indexOf(">Sections<"), html.indexOf(">Length<"));
    expect(sections).toContain("Introduction");
    expect(sections).toContain("Conclusion");
    expect(sections).not.toContain(NOT_STATED);
  });

  it("keeps sections named in chat on the card after the saved session reloads", () => {
    const sheet = "Explain how the New Deal expanded federal power. Write 3 pages, double spaced.";
    const said = "Introduction, Relief and the WPA, and Conclusion";
    const titles = plansFromStudentSections(said).map((plan) => plan.title);
    expect(titles).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
    const session = sessionForNamedTitles({ assignmentText: sheet, titles, utterance: said });
    const saved = autosaveDraftRows({ fieldKey: "loop_session", text: said, session });
    const raw = saved.find((row) => row.fieldKey === "loop_session")!.draftText;
    expect(raw).not.toContain("structuralRequirements");
    const restored = namedSectionsForCard({ sheetText: sheet, structural: null, sessionJson: raw });
    expect(restored).toEqual(titles);
    expect(namedSectionsForCard({ sheetText: sheet, structural: ["Introduction", "Conclusion"], sessionJson: raw })).toEqual([]);
    const req = emptyRequirements();
    req.formattingRules = extractedField(["double spaced"], 0.7, "double spaced");
    const facts = summaryCardFacts(req, sheet, restored);
    expect(facts.sections.map((section) => section.title)).toEqual(titles);
    expect(facts.spacing).toBe("Double spaced");
    const html = renderToStaticMarkup(
      createElement(AssignmentSummaryCard, {
        requirements: req,
        sheetText: sheet,
        namedSections: restored,
        onConfirm: () => undefined,
      }),
    );
    const sections = html.slice(html.indexOf(">Sections<"), html.indexOf(">Length<"));
    expect(sections).toContain("Relief and the WPA");
    expect(sections).not.toContain(NOT_STATED);
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toContain("namedSectionsForCard");
    expect(confirm).toContain("data?.session");
    const route = readFileSync("app/api/papers/[paperId]/autosave/route.ts", "utf8");
    expect(route).toContain('row.field_key !== "loop_session"');
    const fromSession = namedSectionsForCard({ sheetText: sheet, structural: null, sessionJson: JSON.stringify(session) });
    expect(fromSession).toEqual(titles);
    expect(namedSectionsForCard({ sheetText: sheet, structural: null, sessionJson: null })).toEqual([]);
  });
});
