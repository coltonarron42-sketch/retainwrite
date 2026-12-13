import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { namedSectionsForCard, sessionForNamedTitles } from "@/lib/coaching/named-session";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { parseAssignmentFallback } from "@/lib/assignment/parse-fallback";

describe("assignment card facts", () => {
  it("reads number words as length", () => {
    const sheet = "Write about two pages, double spaced.";
    const parsed = parseAssignmentFallback(sheet);
    expect(parsed.length.value?.pagesMin).toBe(2);
    expect(parsed.length.value?.pagesMax).toBe(2);
    expect(parseAssignmentFallback("It needs to be 2 pages.").length.value?.pagesMin).toBe(2);
  });

  it("keeps sections named in chat after the saved session reloads", () => {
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
    const route = readFileSync("app/api/papers/[paperId]/autosave/route.ts", "utf8");
    expect(route).toContain('row.field_key !== "loop_session"');
    const fromSession = namedSectionsForCard({ sheetText: sheet, structural: null, sessionJson: JSON.stringify(session) });
    expect(fromSession).toEqual(titles);
    expect(namedSectionsForCard({ sheetText: sheet, structural: null, sessionJson: null })).toEqual([]);
  });
});
