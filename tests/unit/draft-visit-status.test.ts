import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftFlushNeeded } from "@/lib/papers/use-draft-save";
import { editPageLabel, paperListStatus } from "@/lib/papers/status";

const research = { current_stage: 2, resume: { screen: "stance" } };

describe("opening the draft page", () => {
  it("does not write a drafting resume just because the page was viewed", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).not.toContain('fieldKey: "draft_status"');
    expect(stage).not.toContain('text: "drafting"');
    const page = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    expect(page).toContain("persistProgress={false}");
    expect(page).toContain('exitHref="/app"');
  });

  it("does not flush a prefilled box that the student has not changed", () => {
    const box = { enabled: true, fieldKey: "draft:intro:wip", text: "Schools should start later." };
    expect(draftFlushNeeded(box, { fieldKey: box.fieldKey, text: box.text }, false)).toBe(false);
    expect(draftFlushNeeded({ ...box, text: "Schools should start later so students rest." }, { fieldKey: box.fieldKey, text: box.text }, false)).toBe(true);
    expect(draftFlushNeeded(box, { fieldKey: box.fieldKey, text: box.text }, true)).toBe(false);
  });

  it("shows the same saved status on the paper page, the draft page, and My Papers", () => {
    expect(paperListStatus(research)).toBe("Research");
    expect(editPageLabel(research)).toBe("Research");
    expect(editPageLabel(research, { hasDraft: true })).toBe("Drafting");
    expect(paperListStatus(research, { hasDraft: true })).toBe("Drafting");
    const ready = { current_stage: 2, resume: { screen: "ready" as const } };
    expect(editPageLabel(ready, { hasDraft: true })).toBe("Ready");
    expect(paperListStatus(ready, { hasDraft: true })).toBe("Ready");

    const paperPage = readFileSync("app/app/papers/[paperId]/page.tsx", "utf8");
    const draftPage = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    const mine = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(paperPage).toContain("hasDraft: Object.keys(portal.drafts).length > 0");
    expect(paperPage).toContain("emptySection: emptyConfirmedTitles(portal.sections, portal.drafts).length > 0");
    expect(draftPage).toContain("hasDraft: Object.keys(portal.drafts).length > 0");
    expect(draftPage).toContain("emptySection,");
    expect(draftPage).toContain('keepReady={portal.paper.resume?.screen === "ready" && !emptySection}');
    expect(mine).toContain("emptySection: Boolean(paper.empty_titles?.length)");
    const load = readFileSync("lib/papers/load.ts", "utf8");
    expect(load).toContain('key.endsWith(":wip")');
    expect(load).toContain("paperDraftsFromRows");
  });
});
