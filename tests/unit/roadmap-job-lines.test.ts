import { describe, expect, it } from "vitest";
import { fillWelcome, sectionLabel, WELCOME_BACK_TEMPLATES } from "@/lib/coach/welcome-back";
import { formatStepCounter as sectionStepLabel, readStoredSectionJob as storedSectionJob } from "@/lib/chat/loop-steps";

const RELIEF = "Show how relief programs like the WPA grew federal power.";
const CLOSING = "The closing pulls the paper together and says why the point matters.";

describe("coaching reads the stored section job", () => {
  const sections = [
    { key: "intro", title: "Introduction", needs: "Introduce the work" },
    { key: "relief", title: "Relief and the WPA", needs: RELIEF },
    { key: "end", title: "Lasting Legacy", needs: CLOSING },
  ];

  it("coaching reads the stored section job string cleanly", () => {
    expect(sectionStepLabel(1, 3, sections[1]!.title, storedSectionJob(sections[1]!))).toBe(
      `Section 2 of 3 · Relief and the WPA: ${RELIEF}`,
    );
    expect(sectionStepLabel(2, 3, sections[2]!.title, storedSectionJob(sections[2]!))).toContain(CLOSING);
  });
});

describe("next stop transition", () => {
  it("does not put an extra the before a student-named title", () => {
    // North Star A10: the welcome-back line no longer says "Next stop"; the section label still adds no extra "the".
    expect(WELCOME_BACK_TEMPLATES.some((line) => line.includes("Next stop"))).toBe(false);
    expect(sectionLabel("Relief and the WPA")).toBe("Relief and the WPA");
    const line = fillWelcome(WELCOME_BACK_TEMPLATES[0]!, { done: "Introduction", next: sectionLabel("Relief and the WPA") });
    expect(line).toContain("Relief and the WPA is next");
    expect(sectionLabel("Introduction")).toBe("the Introduction");
  });
});
