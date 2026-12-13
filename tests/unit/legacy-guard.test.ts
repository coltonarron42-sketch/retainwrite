import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Legacy guard (narrow strip, Dec 12, 2026). The old stage/gate model must not creep back.
 * Student-facing copy for the old confirm/lock buttons and imports of the old stage chrome
 * fail this test unless the path is on LEGACY_DEBT (still PENDING in docs/legacy-ledger.md,
 * waiting for its phase) or on KEPT_ALLOW (KEPT or KEPT-BRIDGE in the ledger, with a reason).
 */

const ROOT = process.cwd();
const SCAN_ROOTS = ["app", "components", "lib"];
const PHRASES = ["This looks right", "Yes, lock it in", "Not yet", "Begin coaching", "Continue anyway"];
const CHROME = ["StageShell", "StageProgress", "StageRail", "advanceProductStage"];

/** Old copy still in files the ledger lists as PENDING. Shrinks as phases land; never grows. */
const LEGACY_DEBT: Record<string, string[]> = {
  "components/stages/loop/coaching-loop.tsx": ["This looks right"],
  "components/stages/loop/skeleton-pau-handoff-chat.tsx": ["Not yet"],
  "components/stages/stage1/assignment-intake.tsx": ["Continue anyway"],
  "components/stages/flow-checks/flow-check-flag-panel.tsx": ["Continue anyway"],
  "components/stages/chat/pau-grade-report-card.tsx": ["Continue anyway"],
  "components/papers/export-actions.tsx": ["Continue anyway"],
  "lib/coaching/logicCheck.ts": ["Continue anyway"],
  "lib/stage1/chat-copy.ts": ["Begin coaching"],
  "lib/stage1/voice-turn.ts": ["Begin coaching"],
};

/** Paths the ledger marks KEPT or KEPT-BRIDGE that may keep a match, each with its reason. */
const KEPT_ALLOW: Record<string, string> = {};

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:\\])\/\/.*$/gm, "$1");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Precise: the phrase as a whole string literal or as the whole text of a JSX element.
 * Longer phrases also count inside JSX text ("Skip / Continue anyway"); "Not yet" only counts whole,
 * so prose like "Not yet drafted" is left alone.
 */
function phraseRe(phrase: string): RegExp {
  const p = escapeRe(phrase);
  const jsx = phrase === "Not yet" ? `>\\s*${p}[.!]?\\s*<` : `>[^<>{}]*\\b${p}\\b[^<>{}]*<`;
  return new RegExp(`(["'\`])\\s*${p}[.!]?\\s*\\1|${jsx}`);
}

function chromeRe(name: string): RegExp {
  return new RegExp(`\\b${name}\\b`);
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      walk(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx|js|jsx)$/.test(name)) {
      out.push(relative(ROOT, full).split("\\").join("/"));
    }
  }
}

export function legacyHits(paths: string[], read: (p: string) => string): Record<string, string[]> {
  const hits: Record<string, string[]> = {};
  for (const path of paths) {
    const code = stripComments(read(path));
    const found = [
      ...PHRASES.filter((phrase) => phraseRe(phrase).test(code)),
      ...CHROME.filter((name) => chromeRe(name).test(code)),
    ];
    if (found.length) hits[path] = found;
  }
  return hits;
}

function ledgerStatus(): Map<string, string> {
  const rows = new Map<string, string>();
  const text = readFileSync(join(ROOT, "docs/legacy-ledger.md"), "utf8");
  for (const line of text.split("\n")) {
    const m = /^\|\s*`([^`]+)`\s*\|\s*[^|]*\|\s*([A-Z-]+)\s*\|/.exec(line);
    if (m) rows.set(m[1], m[2]);
  }
  return rows;
}

describe("legacy guard", () => {
  const files: string[] = [];
  for (const root of SCAN_ROOTS) walk(join(ROOT, root), files);
  const hits = legacyHits(files, (p) => readFileSync(join(ROOT, p), "utf8"));
  const ledger = ledgerStatus();

  it("matches precisely (copy, not ordinary words)", () => {
    const sample = legacyHits(["a", "b", "c", "d"], (p) =>
      ({
        a: 'const label = "Not yet";',
        b: "<Button>\n  Skip / Continue anyway\n</Button>",
        c: '// "Begin coaching" was here\nconst s = "Not yet drafted";',
        d: "type R = StageProgressRow; import { x } from './y';",
      })[p] ?? "",
    );
    expect(Object.keys(sample).sort()).toEqual(["a", "b"]);
  });

  it("has no old gate copy or stage chrome outside the debt and kept lists", () => {
    const unexpected = Object.entries(hits)
      .map(([path, found]) => [path, found.filter((f) => !(LEGACY_DEBT[path] ?? []).includes(f))] as const)
      .filter(([path, found]) => found.length && !(path in KEPT_ALLOW));
    expect(unexpected).toEqual([]);
  });

  it("debt entries are still real and still PENDING in the ledger", () => {
    for (const [path, phrases] of Object.entries(LEGACY_DEBT)) {
      expect(ledger.get(path), `${path} must be a PENDING ledger row`).toBe("PENDING");
      for (const phrase of phrases) {
        expect(hits[path] ?? [], `${path} no longer has "${phrase}": drop it from LEGACY_DEBT`).toContain(phrase);
      }
    }
  });

  it("kept allowances are KEPT or KEPT-BRIDGE in the ledger with a reason", () => {
    expect(ledger.get("lib/chat/loop-steps.ts")).toBe("KEPT-BRIDGE");
    for (const [path, reason] of Object.entries(KEPT_ALLOW)) {
      expect(["KEPT", "KEPT-BRIDGE"]).toContain(ledger.get(path));
      expect(reason.trim().length).toBeGreaterThan(10);
    }
  });

  it("flags any new legacy phrase or chrome offence outside the debt list", () => {
    const sample = legacyHits(["new-file.tsx", "chrome-file.tsx"], (p) =>
      ({
        "new-file.tsx": '<button>Yes, lock it in</button>',
        "chrome-file.tsx": 'import { StageRail } from "./rail";',
      })[p] ?? "",
    );
    expect(sample["new-file.tsx"]).toContain("Yes, lock it in");
    expect(sample["chrome-file.tsx"]).toContain("StageRail");
  });
});
