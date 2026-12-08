import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import {
  COACHING_PASTE_SAVE_ERROR,
  validateSectionDraftAutosave,
} from "@/lib/papers/coaching-draft-save-block";
import { isCoachingPastePersistError } from "@/lib/papers/persist";

const pauExample =
  "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.";

describe("#265 coaching example copy guard on save", () => {
  const drafting = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
  const flowChecks = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");

  it("(a) drafting and flow-checks do not block paste with preventDefault", () => {
    expect(drafting).not.toMatch(/onPaste[\s\S]*preventDefault/);
    expect(flowChecks).not.toMatch(/onPaste[\s\S]*preventDefault/);
    expect(drafting).not.toContain("onPaste");
    expect(flowChecks).not.toContain("onPaste");
  });

  it("(b) typed and pasted copies of a Pau example are rejected on save paths", () => {
    const blocklist = [pauExample];
    const typed = { ok: false as const, error: COACHING_PASTE_SAVE_ERROR };
    expect(validateSectionDraftAutosave({ fieldKey: "draft:body1", text: pauExample, blocklist })).toEqual(typed);
    expect(
      validateSectionDraftAutosave({ fieldKey: "draft:body1:wip", text: pauExample, blocklist }),
    ).toEqual(typed);
    expect(textMatchesCoachingExample(pauExample, blocklist)).toBe(true);
    expect(drafting).toContain("coachingPasteBlocked(sentence)");
    expect(drafting).toContain("persistFieldResult");
    expect(drafting).toContain("allowPersist");
    expect(readFileSync("app/api/papers/[paperId]/autosave/route.ts", "utf8")).toContain(
      "validateSectionDraftAutosave",
    );
    expect(readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8")).toContain(
      "validateSectionDraftAutosave",
    );
    expect(flowChecks).toContain("coachingCopyBlocked(draft)");
    expect(flowChecks).toContain("coaching-examples");
  });

  it("(c) shows Pau's coaching sentence when blocked", () => {
    expect(COACHING_PASTE_SAVE_ERROR).toBe(
      "Let's do this in your own words. You can't just copy my example.",
    );
    expect(drafting).toContain("COACHING_PASTE_SAVE_ERROR");
    expect(flowChecks).toContain("COACHING_PASTE_SAVE_ERROR");
    expect(isCoachingPastePersistError(COACHING_PASTE_SAVE_ERROR)).toBe(true);
  });

  it("(d) ordinary student text still saves", () => {
    const blocklist = [pauExample];
    const student = "My school should start later because teenagers need more sleep every morning.";
    expect(validateSectionDraftAutosave({ fieldKey: "draft:intro", text: student, blocklist })).toEqual({ ok: true });
    expect(textMatchesCoachingExample(student, blocklist)).toBe(false);
  });
});