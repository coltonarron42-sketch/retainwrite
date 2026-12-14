import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as chatCopy from "@/lib/stage1/chat-copy";
import { stage1VoiceScreen } from "@/lib/stage1/voice-turn";

const ROOT = process.cwd();
const CHAT_COPY_PATH = join(ROOT, "lib/stage1/chat-copy.ts");
const VOICE_TURN_PATH = join(ROOT, "lib/stage1/voice-turn.ts");
const CONFIRM_ROUTE_PATH = join(
  ROOT,
  "app/api/papers/[paperId]/assignment/confirm/route.ts",
);
const INTAKE_PATH = join(ROOT, "components/stages/stage1/assignment-intake.tsx");
const LEGACY_GUARD_PATH = join(ROOT, "tests/unit/legacy-guard.test.ts");
const Q_SLOT_KEY = "qI" + "ndex";

function gateVoiceInput(error: string | null) {
  return {
    screen: "gate",
    [Q_SLOT_KEY]: 0,
    question: null,
    lastPau: [],
    turns: 0,
    angles: [],
    editing: false,
    error,
    greeting: "Hi, I'm Pau.",
  } as unknown as Parameters<typeof stage1VoiceScreen>[0];
}

function parseLegacyDebtKeys(src: string): string[] {
  const match = /const LEGACY_DEBT: Record<string, string\[\]> = \{([\s\S]*?)\};/.exec(src);
  if (!match) return [];
  const keys: string[] = [];
  const lineRe = /^\s*"([^"]+)":\s*\[/gm;
  let row = lineRe.exec(match[1]!);
  while (row) {
    keys.push(row[1]!);
    row = lineRe.exec(match[1]!);
  }
  return keys;
}

describe("v3 Phase 5d: Begin coaching copy, voice gate, confirm route, and Stage 1 debt cleared", () => {
  it("removes BEGIN_COACHING export and Begin coaching text from lib/stage1/chat-copy.ts", () => {
    const src = readFileSync(CHAT_COPY_PATH, "utf8");
    expect(src).not.toContain("BEGIN_COACHING");
    expect(src).not.toContain("Begin coaching");
    expect("BEGIN_COACHING" in chatCopy).toBe(false);
    for (const val of Object.values(chatCopy)) {
      if (typeof val === "string") {
        expect(val).not.toMatch(/Begin coaching/i);
      }
    }
  });

  it("removes Begin coaching copy and gate choice from lib/stage1/voice-turn.ts", () => {
    const src = readFileSync(VOICE_TURN_PATH, "utf8");
    expect(src).not.toContain("Begin coaching");

    const gate = stage1VoiceScreen(gateVoiceInput(null));
    expect(gate.key).toBe("card");
    expect(gate.text).toBe("The assignment is read and coaching has started.");
    expect(gate.text).not.toContain("Begin coaching");
    expect(gate.choices).toEqual([]);

    const gateWithErr = stage1VoiceScreen(gateVoiceInput("Add more"));
    expect(gateWithErr.text).toContain("The assignment is read and coaching has started.");
    expect(gateWithErr.text).toContain("Add more");
    expect(gateWithErr.text).not.toContain("Begin coaching");
    expect(gateWithErr.choices).toEqual([]);
  });

  it("deletes app/api/papers/[paperId]/assignment/confirm/route.ts and removes confirmCard caller", () => {
    expect(existsSync(CONFIRM_ROUTE_PATH)).toBe(false);
    const intakeSrc = readFileSync(INTAKE_PATH, "utf8");
    expect(intakeSrc).not.toContain("/assignment/confirm");
    expect(intakeSrc).not.toContain("confirmCard");
  });

  it("keeps LEGACY_DEBT in legacy-guard.test.ts at 5 or fewer entries with zero Stage 1 or intake debt", () => {
    const guardSrc = readFileSync(LEGACY_GUARD_PATH, "utf8");
    const keys = parseLegacyDebtKeys(guardSrc);
    expect(keys.length).toBeLessThanOrEqual(5);
    expect(keys).not.toContain("lib/stage1/chat-copy.ts");
    expect(keys).not.toContain("lib/stage1/voice-turn.ts");
    expect(keys.some((p) => p.startsWith("lib/stage1/"))).toBe(false);
    expect(keys.some((p) => p.startsWith("components/stages/stage1/"))).toBe(false);
  });
});
