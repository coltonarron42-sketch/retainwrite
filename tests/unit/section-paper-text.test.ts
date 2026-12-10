import { unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decisionLineFromNotes } from "@/lib/coaching/skeletonRow";
import { paperDraftsFromRows, reloadDraftBox, sectionContentKey } from "@/lib/papers/draft-box";
import { draftFlushNeeded } from "@/lib/papers/use-draft-save";
import { emptyConfirmedTitles, emptySectionNote, resumeScreenAfterEdit, sectionDisplayText, studentDocx, studentPaperFromSaved, studentPdf } from "@/lib/papers/student-paper";
import { paperListStatus } from "@/lib/papers/status";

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
    expect(paper.sections).toEqual([{ key: "intro", title: "Introduction", text: edited }]);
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
    expect(paper.sections).toEqual([{ key: "intro", title: "Introduction", text: "" }]);
    expect(paper.sections[0]?.text).not.toBe(locked);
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
    expect(stage).toContain("fieldKey: focusSection ? wipKey : draftWipKey(boxSection)");
    expect(stage).toContain("sectionContentKey(focusSection)");
    expect(stage).toContain("setExample(labeledExample(current.kind))");
    expect(stage).not.toContain("setDraft(example");
    const read = readFileSync("components/papers/section-read.tsx", "utf8");
    expect(read).not.toContain("Your notes");
  });

  it("a cleared Lasting Legacy stays in the export, needs attention, and is not Ready", () => {
    const sections = [
      { key: "intro", title: "Introduction", status: "confirmed" as const, ideas: ["I think the New Deal expanded federal power."] },
      { key: "lasting", title: "Lasting Legacy", status: "confirmed" as const, ideas: ["The programs outlasted the decade."] },
    ];
    const drafts = { lasting: "" };
    expect(emptyConfirmedTitles(sections, drafts)).toEqual(["Lasting Legacy"]);
    expect(emptySectionNote(["Lasting Legacy"])).toBe(
      "Lasting Legacy is empty. You can keep writing, or export this version anyway.",
    );
    expect(paperListStatus({ current_stage: 2, resume: { screen: "ready" } }, { emptySection: true })).toBe("Drafting");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "ready" } }, { hasDraft: true })).toBe("Ready");
    const paper = studentPaperFromSaved({ title: "How the New Deal Expanded Federal Power", sections, drafts });
    expect(paper.sections.map((section) => section.title)).toEqual(["Introduction", "Lasting Legacy"]);
    expect(paper.sections[1]?.text).toBe("");
    const xml = new TextDecoder().decode(unzipSync(studentDocx(paper))["word/document.xml"]!);
    const pdf = new TextDecoder().decode(studentPdf(paper));
    expect(xml).toContain("Lasting Legacy");
    expect(pdf).toContain("Lasting Legacy");
    expect(xml).toContain("I think the New Deal expanded federal power.");
    const page = readFileSync("components/papers/paper-home.tsx", "utf8");
    expect(page).toContain("NEEDS_ATTENTION");
    expect(page).toContain("emptyTitles");
    const back = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    expect(back).toContain('href={`/app/papers/${paperId}`}');
    expect(back).toContain("data-back-skeleton");
    expect(readFileSync("components/papers/export-actions.tsx", "utf8")).toContain("Continue anyway");
  });

  it("returns to Ready after a cleared section is filled in again", () => {
    const sections = [
      { key: "intro", status: "confirmed" as const, ideas: ["I think the New Deal expanded federal power."] },
      { key: "body", status: "confirmed" as const, ideas: ["Relief programs grew federal power."] },
      { key: "lasting", status: "confirmed" as const, ideas: ["The programs outlasted the decade."] },
    ];
    const cleared = { lasting: "" };
    expect(resumeScreenAfterEdit(sections, cleared, { key: "lasting", text: "" })).toBe("drafting");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "drafting" } }, { emptySection: true })).toBe("Drafting");
    const refilled = "The programs outlasted the decade.";
    expect(resumeScreenAfterEdit(sections, cleared, { key: "lasting", text: refilled })).toBe("ready");
    expect(paperListStatus({ current_stage: 2, resume: { screen: "ready" } }, { hasDraft: true })).toBe("Ready");
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("resumeScreenAfterEdit");
    expect(readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8")).toContain("sectionFacts=");
  });
});
