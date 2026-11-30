import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { draftWipKey, reloadDraftBox } from "@/lib/papers/draft-box";
import { draftFlushNeeded } from "@/lib/papers/use-draft-save";

const notes = "Schools should start later because students are tired in the morning.";
const typed = `${notes} They need more sleep.`;

describe("typed draft text survives a reload", () => {
  it("reads the same key the box writes, and uses Your notes only when that row is missing", () => {
    const sectionKey = "intro";
    const fieldKey = draftWipKey(sectionKey);
    expect(fieldKey).toBe("draft:intro:wip");

    const stored = autosaveDraftRows({ fieldKey, text: typed, submitted: false });
    expect(stored.map((row) => row.fieldKey)).toEqual([fieldKey]);
    expect(stored[0]?.draftText).toBe(typed);

    const rows = stored.map((row) => ({ field_key: row.fieldKey, draft_text: row.draftText }));
    expect(reloadDraftBox({ sectionKey, notesPrefill: notes, rows })).toBe(typed);
    expect(reloadDraftBox({ sectionKey, notesPrefill: notes, rows: [] })).toBe(notes);
    expect(
      reloadDraftBox({
        sectionKey,
        notesPrefill: notes,
        rows: [{ field_key: draftWipKey("body"), draft_text: typed }],
      }),
    ).toBe(notes);
  });

  it("does not flush the Your notes prefill when the student has not changed it", () => {
    expect(
      draftFlushNeeded(
        { enabled: true, fieldKey: draftWipKey("intro"), text: notes },
        { fieldKey: draftWipKey("intro"), text: notes },
        false,
      ),
    ).toBe(false);
    expect(
      draftFlushNeeded(
        { enabled: true, fieldKey: draftWipKey("intro"), text: typed },
        { fieldKey: draftWipKey("intro"), text: notes },
        false,
      ),
    ).toBe(true);
  });

  it("is what the draft page loads into the box", () => {
    const page = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    const portal = readFileSync("lib/papers/load.ts", "utf8");
    expect(page).toContain("focusSection={target.key}");
    expect(page).toContain("savedWip={portal.wip[target.key]}");
    expect(stage).toContain('const boxSection = focusSection || plan[index]?.key || "section"');
    expect(stage).toContain("draftWipKey(boxSection)");
    expect(stage).toContain("draftWipKey(focusSection)");
    expect(stage).toContain("draftBoxText(lockedSeed, savedWip)");
    expect(stage).toContain("useState(boxSeed)");
    expect(portal).toContain("sectionDraftsFromSaves");
  });
});
