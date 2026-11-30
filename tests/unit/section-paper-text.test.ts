import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { paperDraftsFromRows, reloadDraftBox, sectionContentKey } from "@/lib/papers/draft-box";
import { draftFlushNeeded } from "@/lib/papers/use-draft-save";
import { sectionDisplayText, studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";

const locked = "I think high schools should start later because teenagers' body clocks shift.";
const edited = "I think later bells help tired students learn.";

describe("an edit is the section", () => {
  const sections = [
    { key: "intro", title: "Introduction", status: "confirmed", ideas: ["The sky is green.", locked] },
  ];

  it("shows the saved edit in the box, on the skeleton, and in Word and PDF", () => {
    const rows = [{ field_key: sectionContentKey("intro"), draft_text: edited }];
    expect(reloadDraftBox({ sectionKey: "intro", notesPrefill: locked, rows })).toBe(edited);
    const drafts = paperDraftsFromRows(rows);
    expect(sectionDisplayText(drafts, "intro", [locked])).toBe(edited);
    expect(decisionLineFromNotes([sectionDisplayText(drafts, "intro", [locked])])).toBe(edited);

    const paper = studentPaperFromSaved({
      title: "Later start",
      sections,
      drafts,
    });
    expect(paper.sections).toEqual([{ title: "Introduction", text: edited }]);
    const xml = new TextDecoder().decode(unzipSync(studentDocx(paper))["word/document.xml"]!);
    const pdf = new TextDecoder().decode(studentPdf(paper));
    expect(xml).toContain(edited);
    expect(pdf).toContain(edited);
    expect(xml).not.toContain(locked);
    expect(xml).not.toContain("The sky is green.");
    expect(pdf).not.toContain("example");
  });

  it("keeps the locked sentence, with its casing, until the student saves an edit", () => {
    expect(reloadDraftBox({ sectionKey: "intro", notesPrefill: locked, rows: [] })).toBe(locked);
    expect(sectionDisplayText({}, "intro", ["The sky is green.", locked])).toBe(locked);
    const paper = studentPaperFromSaved({ title: "Later start", sections, drafts: {} });
    expect(paper.sections[0]?.text).toBe(locked);
  });

  it("a cleared save does not bring the locked sentence back", () => {
    const drafts = paperDraftsFromRows([{ field_key: sectionContentKey("intro"), draft_text: "" }]);
    expect(sectionDisplayText(drafts, "intro", [locked])).toBe("");
    const paper = studentPaperFromSaved({ title: "Later start", sections, drafts });
    expect(paper.sections).toEqual([]);
    expect(
      draftFlushNeeded(
        { enabled: true, fieldKey: sectionContentKey("intro"), text: "" },
        { fieldKey: sectionContentKey("intro"), text: locked },
        false,
      ),
    ).toBe(true);
  });

  it("Saved is the section content key, and an example stays out of the box", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("fieldKey: focusSection ? contentKey : draftWipKey(boxSection)");
    expect(stage).toContain("sectionContentKey(focusSection)");
    expect(stage).toContain("setExample(labeledExample(current.kind))");
    expect(stage).not.toContain("setDraft(example");
    const read = readFileSync("components/papers/section-read.tsx", "utf8");
    expect(read).not.toContain("Your notes");
  });
});
