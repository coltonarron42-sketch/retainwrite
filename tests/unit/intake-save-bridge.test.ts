import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const COMPLETE_ROUTE = resolve(
  ROOT,
  "app/api/papers/[paperId]/intake/complete/route.ts",
);
const INTAKE_CLIENT = resolve(
  ROOT,
  "components/stages/stage1/assignment-intake.tsx",
);

describe("intake save bridge routes", () => {
  it("intake complete route exists", () => {
    expect(existsSync(COMPLETE_ROUTE)).toBe(true);
  });

  it("intake complete route does not import from lib/stages/ or lib/assignment/confirm or return 409", () => {
    const completeSrc = readFileSync(COMPLETE_ROUTE, "utf8");

    expect(completeSrc).not.toMatch(/lib\/stages\//);
    expect(completeSrc).not.toMatch(/lib\/assignment\/confirm\b/);
    expect(completeSrc).not.toMatch(/\bassertAssignmentConfirmGate\b/);
    expect(completeSrc).not.toMatch(/\bintakeCompleteAllowed\b/);
    expect(completeSrc).not.toMatch(/status:\s*409/);
    expect(completeSrc).toMatch(/\bassignmentRequirementsSchema\b/);
  });

  it("intake complete route saves assignments and papers rows", () => {
    const completeSrc = readFileSync(COMPLETE_ROUTE, "utf8");
    expect(completeSrc).toMatch(/\.from\("assignments"\)\s*\.upsert\(/);
    expect(completeSrc).toMatch(/\.from\("papers"\)\s*\.update\(/);
  });

  it("intake complete route writes profile, context, ghost script, and sets current_stage", () => {
    const completeSrc = readFileSync(COMPLETE_ROUTE, "utf8");
    expect(completeSrc).toMatch(/\brefreshVoiceProfile\b/);
    expect(completeSrc).toMatch(/\bwritePaperContext\b/);
    expect(completeSrc).toMatch(/\bensureGhostScript\b/);
    expect(completeSrc).toMatch(/\.from\("papers"\)\s*\.update\(\{\s*current_stage:/);
  });

  it("intake client calls intake/complete on non-demo path and routes to /chat?mode=coach", () => {
    const clientSrc = readFileSync(INTAKE_CLIENT, "utf8");
    expect(clientSrc).toContain("/intake/complete");
    expect(clientSrc).toContain("/chat?mode=coach");
  });
});
