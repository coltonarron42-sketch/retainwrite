import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { extractFirstUrl as linkIn, readConfirmTurns as parseConfirmTurns } from "@/lib/stage1/source-capture";
import { restartDelayMs, callStatusText } from "@/lib/voice/call";
import { chunkSentence, utteranceBudgetMs } from "@/lib/voice/speech";

const read = (p: string) => readFileSync(p, "utf8");

describe("A: one Pau reply per turn", () => {
  it("PauPauGroup renders every paragraph inside ONE bubble", () => {
    const src = read("components/stages/stage1/chat-bubbles.tsx");
    const group = src.slice(src.indexOf("export function PauPauGroup"), src.indexOf("export type SentAttachment"));
    expect(group.match(/className=\{cn\(BUBBLE/g)).toHaveLength(1);
    expect(group).toContain("data-pau-turn");
  });
  it("greeting and first question are one reply, also in rebuilt history", () => {
    const src = read("components/stages/stage1/assignment-intake.tsx");
    expect(src).not.toContain("<PauPauBubble>{ASSIGNMENT_GREETING}</PauPauBubble>");
    expect(src.match(/bubbles=\{\[ASSIGNMENT_GREETING, ASSIGNMENT_ASK\]\}/g)!.length).toBeGreaterThanOrEqual(1);
  });
  it("intro and the first question share one reply", () => {
    const src = read("components/stages/stage1/assignment-intake.tsx");
    expect(src).not.toContain("bubbles={i === 0 ? [...introBubbles, ...(askedAs.current[item.id] ?? [item.text])] : askedAs.current[item.id] ?? [item.text]}");
    // QA 11:08 (lost-path order): once she has replied in place to the first question, the intro stays above those replies.
    expect(src).not.toContain("keepAsked(q.id, editing");
    expect(src).not.toContain("introAbove && !asideQ");
    // QA round 5 (3): intro + the first question stay one turn above her in-place replies.
    expect(src).not.toContain("asideQ && introAbove");
    expect(src).not.toContain("<PauPauGroup bubbles={INTRO_BUBBLES} />");
  });
  it("the hesitation offer, its choices and the answer are one reply", () => {
    const src = read("components/stages/stage1/hesitation.tsx");
    expect(src.match(/<PauPauGroup/g)).toHaveLength(1);
    expect(src).not.toContain("PauPauBubble");
  });
});

describe("C: saved turns and link capture", () => {
  it("parses valid confirm turns and drops invalid entries", () => {
    const turns = parseConfirmTurns(
      JSON.stringify([
        { role: "pau", paras: ["read-back"] },
        { role: "student", text: "it's 1500 words" },
        { role: "pau", paras: ["Got it."], apply: { updates: { wordsMin: 1500 } } },
        { role: "bogus" },
      ]),
    );
    expect(turns).toHaveLength(3);
  });
  it("extracts a link from a reply", () => {
    expect(linkIn("here: https://example.com/a.pdf.")).toBe("https://example.com/a.pdf");
    expect(linkIn("no link")).toBeNull();
  });
});

describe("D: mobile voice", () => {
  afterEach(() => {
    const g = globalThis as Record<string, unknown>;
    delete g.window;
    delete g.SpeechSynthesisUtterance;
    vi.restoreAllMocks();
  });

  function fakeSynth(opts: { endEvents?: boolean; startEvents?: boolean } = {}) {
    const spoken: string[] = [];
    class U {
      text: string;
      volume = 1;
      rate = 1;
      lang = "";
      voice: unknown = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    const synth = {
      paused: false,
      speak(u: U) {
        spoken.push(u.text);
        if (opts.startEvents !== false) setTimeout(() => u.onstart?.(), 0);
        if (opts.endEvents !== false) setTimeout(() => u.onend?.(), 0);
      },
      cancel() {},
      resume() {},
      getVoices: () => [],
    };
    const g = globalThis as Record<string, unknown>;
    g.window = { speechSynthesis: synth, SpeechSynthesisUtterance: U };
    g.SpeechSynthesisUtterance = U;
    return spoken;
  }

  it("holds Pau's words until the first tap on phones, then plays them", async () => {
    const spoken = fakeSynth();
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: false } });
    const mod = await import("@/lib/voice/speech");
    mod.__resetSpeech();
    mod.speak(["Hi, I'm Pau."]);
    await new Promise((r) => setTimeout(r, 20));
    expect(spoken).toEqual([]);
    mod.unlockSpeech();
    await new Promise((r) => setTimeout(r, 120));
    expect(spoken[0]).toBe(" "); // the silent unlock utterance, inside the tap
    expect(spoken).toContain("Hi, I'm Pow.");
    mod.stopSpeech();
  });

  it("a missing onend can't stall the queue (watchdog)", async () => {
    vi.useFakeTimers();
    const spoken = fakeSynth({ endEvents: false });
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
    const mod = await import("@/lib/voice/speech");
    mod.__resetSpeech();
    mod.speak(["One. Two."]);
    vi.advanceTimersByTime(100);
    expect(spoken).toEqual(["One."]);
    vi.advanceTimersByTime(utteranceBudgetMs("One.") + 200);
    expect(spoken).toEqual(["One.", "Two."]);
    mod.stopSpeech();
    vi.useRealTimers();
  });

  it("long sentences are chunked for Chrome's cutoff", () => {
    const long = Array.from({ length: 30 }, (_, i) => `part ${i}`).join(", ") + ".";
    const chunks = chunkSentence(long, 60);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 90)).toBe(true);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toBe(long);
  });

  it("call helpers: restart backoff and fallback text", () => {
    expect(restartDelayMs(1)).toBe(250);
    expect(restartDelayMs(10)).toBe(4000);
    expect(callStatusText("unsupported")).toMatch(/type your reply/);
    expect(callStatusText("blocked")).toMatch(/blocked/);
  });

  it("voice call: listens between turns, pauses while Pau talks, auto-sends, mute persists", () => {
    const src = read("components/stages/stage1/chat-composer.tsx");
    expect(src).toMatch(/const wantListen =\s*callOn && !micMuted && !speaking && !sending/);
    expect(src).toContain("SILENCE_SEND_MS");
    expect(src).toContain("sendRef.current();");
    expect(src).toMatch(/rec\.onend = \(\) => \{[\s\S]{0,900}startCallSession\(\)/);
    expect(src).toContain("unlockSpeech();");
    expect(read("lib/voice/prefs.ts")).toContain('micMuted: "pau_mic_muted"');
    const voice = read("components/stages/stage1/voice.tsx");
    expect(voice).toContain("export function MicMuteButton");
    expect(voice).toMatch(/if \(next\) \{\s*\/\/[^\n]*\n\s*unlockSpeech\(\);/);
  });
});
