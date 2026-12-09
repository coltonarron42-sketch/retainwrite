import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { draftWipKey, reloadDraftBox, sectionContentKey } from "@/lib/papers/draft-box";
import { draftFlushNeeded } from "@/lib/papers/use-draft-save";

const notes = "Schools should start later because students are tired in the morning.";
const typed = `${notes} They need more sleep.`;

describe("typed draft text survives a reload", () => {
  it("reads the section content the box writes, and uses the locked sentence only when that row is missing", () => {
    const sectionKey = "intro";
    const fieldKey = sectionContentKey(sectionKey);
    expect(fieldKey).toBe("draft:intro");

    const stored = autosaveDraftRows({ fieldKey, text: typed, submitted: true });
    expect(stored.map((row) => row.fieldKey)).toEqual([fieldKey]);
    expect(stored[0]?.draftText).toBe(typed);

    const rows = stored.map((row) => ({ field_key: row.fieldKey, draft_text: row.draftText }));
    expect(reloadDraftBox({ sectionKey, notesPrefill: notes, rows })).toBe(typed);
    expect(reloadDraftBox({ sectionKey, notesPrefill: notes, rows: [] })).toBe(notes);
    expect(
      reloadDraftBox({
        sectionKey,
        notesPrefill: notes,
        rows: [{ field_key: sectionContentKey("body"), draft_text: typed }],
      }),
    ).toBe(notes);
    expect(
      reloadDraftBox({
        sectionKey,
        notesPrefill: notes,
        rows: [{ field_key: draftWipKey(sectionKey), draft_text: typed }],
      }),
    ).toBe(typed);
  });

  it("does not flush the Your notes prefill when the student has not changed it", () => {
    expect(
      draftFlushNeeded(
        { enabled: true, fieldKey: sectionContentKey("intro"), text: notes },
        { fieldKey: sectionContentKey("intro"), text: notes },
        false,
      ),
    ).toBe(false);
    expect(
      draftFlushNeeded(
        { enabled: true, fieldKey: sectionContentKey("intro"), text: typed },
        { fieldKey: sectionContentKey("intro"), text: notes },
        false,
      ),
    ).toBe(true);
  });

  it("is what the draft page loads into the box", () => {
    const page = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    const portal = readFileSync("lib/papers/load.ts", "utf8");
    expect(page).toContain("focusSection={target.key}");
    expect(page).toContain("savedContent={");
    expect(stage).toContain('const boxSection = focusSection || plan[index]?.key || "section"');
    expect(stage).toContain("sectionContentKey(focusSection");
    expect(stage).toContain("draftBoxText(lockedSeed, savedContent)");
    expect(stage).toMatch(/focusSection \? "" : lockedSeed \? "" : boxSeed/);
    expect(stage).toContain("draftWipKey(focusSection)");
    expect(stage).toContain("committedSectionText");
    expect(portal).toContain("paperDraftsFromRows");
  });
});
