import { describe, expect, it } from "vitest";
import { PAU_CORE_PROMPT, PAU_GOAL } from "@/lib/coach/pau-prompt";
import { STAGE_PURPOSE } from "@/lib/stage1/paper-context";

describe("Phase 6a1: v3 prompt copy cleanup", () => {
  it("removes Begin coaching, section roadmap, and lock scripts while keeping core coaching invariants", () => {
    expect(PAU_GOAL).not.toMatch(/Begin coaching/i);
    expect(PAU_GOAL).not.toMatch(/section roadmap/i);
    expect(PAU_GOAL).not.toMatch(/lock the idea/i);
    expect(PAU_GOAL).not.toMatch(/locked ideas/i);
    expect(PAU_CORE_PROMPT).toMatch(/Keep the student focused on their paper/);
    expect(PAU_CORE_PROMPT).toMatch(/teach first or ask first is your judgment/);
    expect(PAU_CORE_PROMPT).toMatch(/Never write their sentences/);

    const stageCopy = `${STAGE_PURPOSE[1]} ${STAGE_PURPOSE[2]} ${STAGE_PURPOSE[3]}`;
    expect(stageCopy).not.toMatch(/Begin coaching/i);
    expect(stageCopy).not.toMatch(/section roadmap/i);
    expect(stageCopy).not.toMatch(/confirm, and lock/i);
  });
});
