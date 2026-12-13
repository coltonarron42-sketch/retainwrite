import { describe, expect, it } from "vitest";
import { fillWelcome, sectionLabel, WELCOME_BACK_TEMPLATES } from "@/lib/coach/welcome-back";

describe("next stop transition", () => {
  it("does not put an extra the before a student-named title", () => {
    const template = WELCOME_BACK_TEMPLATES.find((line) => line.includes("Next stop"));
    expect(template).toBeTruthy();
    const line = fillWelcome(template!, { done: "Introduction", next: sectionLabel("Relief and the WPA") });
    expect(line).toContain("Next stop: Relief and the WPA.");
    expect(line).not.toContain("Next stop: the Relief");
    expect(sectionLabel("Introduction")).toBe("the Introduction");
  });
});
