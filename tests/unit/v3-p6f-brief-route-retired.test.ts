import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generateReadback } from "@/lib/server/paper-context/brief";
import { smartReadingAsk } from "@/lib/config/material-policy";
import { currentSummaries } from "@/lib/stage1/paper-context";

const rootDir = process.cwd();
const read = (relPath: string) => readFileSync(join(rootDir, relPath), "utf8");

describe("Phase 6f: retire dead intake/brief route", () => {
  it("deletes intake/brief/route.ts and its sole client helper fetch-timeout.ts from disk", () => {
    expect(existsSync(join(rootDir, "app/api/papers/[paperId]/intake/brief/route.ts"))).toBe(false);
    expect(existsSync(join(rootDir, "lib/net/fetch-timeout.ts"))).toBe(false);
  });

  it("removes /intake/brief calls and fetch-timeout import from assignment-intake.tsx", () => {
    const src = read("components/stages/stage1/assignment-intake.tsx");
    expect(src).not.toContain("/intake/brief");
    expect(src).not.toContain("lib/net/fetch-timeout");
    expect(src).not.toContain("fetchWithTimeout");
  });

  it("removes /intake/brief mount fetch from coaching-loop.tsx", () => {
    const src = read("components/stages/loop/coaching-loop.tsx");
    expect(src).not.toContain("/intake/brief");
  });

  it("un-exports brief-route-only internals in brief.ts while keeping live exports intact", () => {
    expect(typeof generateReadback).toBe("function");
    const src = read("lib/server/paper-context/brief.ts");
    for (const kept of ["generateReadback", "bookLevelTitle", "chapterOf", "CHAPTER_CLAIM", "pageShowsChapter", "shortWork"]) {
      expect(src).toMatch(new RegExp(`export\\s+(?:async\\s+function|function|const)\\s+${kept}\\b`));
    }
    for (const retired of [
      "AssignmentBasics",
      "WorkInvestigation",
      "summarizeText",
      "generalBackground",
      "investigateWork",
      "workSummaries",
      "authorOf",
      "generateOptions",
      "materialMore",
    ]) {
      expect(src).not.toMatch(new RegExp(`export\\s+(?:async\\s+function|function|type)\\s+${retired}\\b`));
    }
    expect(src).not.toMatch(/export\s+async\s+function\s+f\w+(?:NamedWork|Video)\b/);
  });

  it("un-exports brief-route-only internals in material-policy.ts and paper-context.ts while keeping live exports intact", () => {
    expect(typeof smartReadingAsk).toBe("function");
    expect(typeof currentSummaries).toBe("function");

    const policySrc = read("lib/config/material-policy.ts");
    expect(policySrc).toMatch(/export\s+function\s+smartReadingAsk\b/);
    expect(policySrc).toMatch(/export\s+const\s+MATERIAL_SOURCE_POLICY\b/);
    expect(policySrc).not.toMatch(/export\s+function\s+materialPolicy\b/);
    expect(policySrc).not.toMatch(/export\s+function\s+missingReadingAsk\b/);

    const ctxSrc = read("lib/stage1/paper-context.ts");
    expect(ctxSrc).toMatch(/export\s+function\s+currentSummaries\b/);
    expect(ctxSrc).toMatch(/export\s+function\s+verifiedSummaries\b/);
    expect(ctxSrc).not.toMatch(/export\s+const\s+READING_MAX_CHARS\b/);
    expect(ctxSrc).not.toMatch(/export\s+function\s+bestSummary\b/);
  });
});
