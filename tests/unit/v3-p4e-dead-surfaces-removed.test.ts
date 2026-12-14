import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DELETED_FILES = [
  "components/stages/flow-checks/flow-check-flag-panel.tsx",
  "components/checker/checker-tool.tsx",
  "components/stages/source-hint.tsx",
  "app/api/papers/[paperId]/intake/story-options/route.ts",
  "app/api/papers/[paperId]/intake/story-pick/route.ts",
  "lib/stages/section-lookahead.ts",
] as const;

const REMOVED_SPECIFIERS = [
  "flow-check-flag-panel",
  "checker-tool",
  "components/stages/source-hint",
  "intake/story-options/route.ts",
  "intake/story-pick/route.ts",
  "section-lookahead",
] as const;

const SELF_TEST = "tests/unit/v3-p4e-dead-surfaces-removed.test.ts";

function walkSourceFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      out.push(full.split("\\").join("/"));
    }
  }
  return out;
}

function readLedgerStatuses(): Map<string, string> {
  const rows = new Map<string, string>();
  const text = readFileSync("docs/legacy-ledger.md", "utf8");
  for (const line of text.split("\n")) {
    const match = /^\|\s*`([^`]+)`\s*\|\s*[^|]*\|\s*([A-Z-]+)\s*\|/.exec(line);
    if (match) rows.set(match[1], match[2]);
  }
  return rows;
}

function parseLegacyDebtEntries(src: string): string[] {
  const blockMatch = /const LEGACY_DEBT:[\s\S]*?=\s*\{([\s\S]*?)\n\};/.exec(src);
  if (!blockMatch) return [];
  const keys: string[] = [];
  for (const match of blockMatch[1].matchAll(/^\s*"([^"]+)":\s*\[/gm)) {
    keys.push(match[1]);
  }
  return keys;
}

describe("Phase 4e: dead PENDING UI, routes, and LEGACY_DEBT shrink", () => {
  it("deletes all 6 dead PENDING routes, UI components, and helpers from disk", () => {
    const stillOnDisk = DELETED_FILES.filter((file) => existsSync(file));
    expect(stillOnDisk).toEqual([]);
  });

  it("leaves zero importers or file references to deleted modules across app, components, lib, and tests", () => {
    const files = [
      ...walkSourceFiles("app"),
      ...walkSourceFiles("components"),
      ...walkSourceFiles("lib"),
      ...walkSourceFiles("tests"),
    ].filter((file) => file !== SELF_TEST);

    const hits: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      for (const spec of REMOVED_SPECIFIERS) {
        if (src.includes(spec)) {
          hits.push(`${file} -> ${spec}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  it("removes flow-check-flag-panel.tsx from LEGACY_DEBT and stays at 8 or fewer", () => {
    const guardSrc = readFileSync("tests/unit/legacy-guard.test.ts", "utf8");
    const debtKeys = parseLegacyDebtEntries(guardSrc);
    expect(debtKeys).not.toContain("components/stages/flow-checks/flow-check-flag-panel.tsx");
    expect(debtKeys.length).toBeLessThanOrEqual(8);
  });

  it("keeps live Flow Checks UI checks pointed at flow-checks-stage.tsx", () => {
    const stageTest = readFileSync("tests/unit/flow-checks-stage.test.ts", "utf8");
    const hintsTest = readFileSync("tests/unit/flow-coaching-hints.test.ts", "utf8");
    expect(stageTest).toContain('readFileSync("components/stages/flow-checks/flow-checks-stage.tsx"');
    expect(hintsTest).toContain('readFileSync("components/stages/flow-checks/flow-checks-stage.tsx"');
  });

  it("moves all 7 Phase 4e rows in docs/legacy-ledger.md off PENDING", () => {
    const statuses = readLedgerStatuses();
    for (const deleted of DELETED_FILES) {
      expect(statuses.get(deleted), deleted).toBe("DELETED");
    }
    expect(statuses.get("tests/unit/flow-check-voice.test.ts")).toBe("KEPT");
  });
});
