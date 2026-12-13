import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildInstructions } from "@/lib/voice/realtime/persona";

const chat = readFileSync("components/stages/loop/stance-chat.tsx", "utf8");
const relay = readFileSync("lib/voice/realtime/relay.ts", "utf8");

describe("lock-in turn: new ideas are discussion, a replacement needs a swap yes", () => {
  it("typed and spoken take the same path: the swap yes comes before the lock-in yes, and other words never save", () => {
    const swapAt = chat.indexOf("if (noteTurn && pending)");
    const yesAt = chat.indexOf("if (choiceTurn && yes)");
    expect(swapAt).toBeGreaterThan(0);
    expect(swapAt).toBeLessThan(yesAt);
    expect(chat).not.toMatch(/\{ replace: true, text \}/);
    expect(chat).toMatch(/return "swap_ask"/);
    expect(chat).toMatch(/return "discussion"/);
  });
  it("voice: she never asks the swap herself; the relay says the app's question once", () => {
    expect(buildInstructions("x")).toMatch(/Teach, then ask/);
    expect(buildInstructions("x")).not.toMatch(/Never ask that yourself/);
    expect(relay).toMatch(/e\.result === "swap_ask"/);
    expect(relay).toMatch(/upSend\(say\(SWAP_ASK\)\)/);
  });
});

describe("low priority: cut-off, stale note, late prompt", () => {
  it("no wrap-up after a cut-off", () => {
    expect(relay).toMatch(/r\?\.status !== "cancelled" && !speechActive && \(names\.includes/);
    expect(relay).toMatch(/You were just cut off mid-reply/);
  });
  it("spoken words after a lock-in never land in the box", () => {
    expect(chat).toMatch(/if \(fromVoice\) return "tap_needed";\n\s+restore\(\);/);
  });
  it("a late choice prompt is dropped", () => {
    expect(relay).toMatch(/speechActive \|\| speechAt > asked0\) return;\n\s+if \(choicesNow\(\)\.join\("\|"\) !== choices0 \|\| Date\.now\(\) - asked0 > 8_000\) return;/);
  });
});
