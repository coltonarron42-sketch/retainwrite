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

  it("shows Drafting in focus mode even when the paper is Ready (#257)", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toContain("statusEyebrow");
    expect(stage).toContain('focusSection ? "Drafting"');
  });
});
