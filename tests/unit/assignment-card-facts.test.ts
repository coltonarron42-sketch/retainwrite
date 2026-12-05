import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssignmentSummaryCard } from "@/components/stages/stage1/assignment-summary-card";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import { NOT_STATED, summaryCardFacts } from "@/lib/stage1/summary-card";

describe("assignment card facts", () => {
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
});
