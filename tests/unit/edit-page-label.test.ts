import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { editPageLabel } from "@/lib/papers/status";

describe("edit page status label", () => {
  it("labels a Ready paper Ready even when a draft already exists", () => {
    expect(
      editPageLabel({ current_stage: 2, resume: { screen: "ready" } }, { hasDraft: true }),
    ).toBe("Ready");
  });

  it("keeps Drafting only when the paper is actually drafting", () => {
    expect(editPageLabel({ current_stage: 2, resume: { screen: "drafting" } })).toBe("Drafting");
    expect(editPageLabel({ current_stage: 2, resume: null })).toBe("Research");
  });

  it("passes the real status into the edit page and does not hardcode Drafting there", () => {
    const page = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(page).toContain("editPageLabel");
    expect(page).toContain("stageLabel=");
    expect(stage).toContain('data-edit-status');
    expect(stage).toContain('showReady ? "Ready" : stageLabel');
    expect(stage).not.toContain(">Drafting</p>");
  });
});
