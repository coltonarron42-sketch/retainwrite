import { describe, expect, it } from "vitest";
import {
  appendVoiceArchive,
  normVoiceCompare,
  voiceThreadAfterCall,
} from "@/lib/voice/drafting-voice-transcript";

describe("drafting main-chat voice transcript (v4b)", () => {
  it("drops a student line that matches a saved sentence", () => {
    const saved = ["I made up a company called Trailhead Coffee, a small roaster that sells beans to hikers and campers."];
    const live = [
      { who: "pau" as const, text: "Now name your company and say what it does." },
      {
        who: "you" as const,
        text: "I made up a company called Trailhead Coffee, a small roaster that sells beans to hikers and campers.",
        saved: true,
      },
      { who: "pau" as const, text: "Added. Last move: tell your reader what the paper will cover." },
    ];
    const thread = voiceThreadAfterCall(live, saved);
    expect(thread.some((line) => line.who === "you")).toBe(false);
    expect(thread.filter((line) => line.who === "pau")).toHaveLength(2);
  });

  it("dedupes repeated Pau lines in one archive pass", () => {
    const live = [
      { who: "pau" as const, text: "Tell me about your company." },
      { who: "pau" as const, text: "Tell me about your company." },
    ];
    const thread = voiceThreadAfterCall(live, []);
    expect(thread).toHaveLength(1);
  });

  it("appendVoiceArchive keeps prior blocks and skips duplicate keys", () => {
    const prev = [{ who: "pau" as const, text: "Hi." }];
    const next = [
      { who: "pau" as const, text: "Hi." },
      { who: "you" as const, text: "Hello." },
    ];
    expect(appendVoiceArchive(prev, next)).toEqual([
      { who: "pau", text: "Hi." },
      { who: "you", text: "Hello." },
    ]);
  });

  it("normVoiceCompare ignores punctuation", () => {
    expect(normVoiceCompare("Hello, world!")).toBe(normVoiceCompare("hello world"));
  });
});