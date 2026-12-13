import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const CONFIRM_ROUTE = resolve(
  ROOT,
  "app/api/papers/[paperId]/assignment/confirm/route.ts",
);
const COMPLETE_ROUTE = resolve(
  ROOT,
  "app/api/papers/[paperId]/intake/complete/route.ts",
);
const INTAKE_CLIENT = resolve(
  ROOT,
  "components/stages/stage1/assignment-intake.tsx",
);

describe("intake save bridge routes", () => {
  it("both assignment confirm and intake complete routes exist", () => {
    expect(existsSync(CONFIRM_ROUTE)).toBe(true);
    expect(existsSync(COMPLETE_ROUTE)).toBe(true);
  });

  it("neither route imports from lib/stages/ or lib/assignment/confirm or returns 409", () => {
    const confirmSrc = readFileSync(CONFIRM_ROUTE, "utf8");
    const completeSrc = readFileSync(COMPLETE_ROUTE, "utf8");

    for (const src of [confirmSrc, completeSrc]) {
      expect(src).not.toMatch(/lib\/stages\//);
      expect(src).not.toMatch(/lib\/assignment\/confirm\b/);
      expect(src).not.toMatch(/\bassertAssignmentConfirmGate\b/);
      expect(src).not.toMatch(/\bintakeCompleteAllowed\b/);
      expect(src).not.toMatch(/status:\s*409/);
      expect(src).toMatch(/\bassignmentRequirementsSchema\b/);
    }
  });

  it("confirm route saves assignments and papers rows", () => {
    const confirmSrc = readFileSync(CONFIRM_ROUTE, "utf8");
    expect(confirmSrc).toMatch(/\.from\("assignments"\)\s*\.upsert\(/);
    expect(confirmSrc).toMatch(/\.from\("papers"\)\s*\.update\(/);
  });

  it("intake complete route writes profile, context, ghost script, and sets current_stage", () => {
    const completeSrc = readFileSync(COMPLETE_ROUTE, "utf8");
    expect(completeSrc).toMatch(/\brefreshVoiceProfile\b/);
    expect(completeSrc).toMatch(/\bwritePaperContext\b/);
    expect(completeSrc).toMatch(/\bensureGhostScript\b/);
    expect(completeSrc).toMatch(/\.from\("papers"\)\s*\.update\(\{\s*current_stage:/);
  });

  it("intake client calls both routes on non-demo path and routes to /chat?mode=coach", () => {
    const clientSrc = readFileSync(INTAKE_CLIENT, "utf8");
    expect(clientSrc).toContain("/assignment/confirm");
    expect(clientSrc).toContain("/intake/complete");
    expect(clientSrc).toContain("/chat?mode=coach");
  });
});
