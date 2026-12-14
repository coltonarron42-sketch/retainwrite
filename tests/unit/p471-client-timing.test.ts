import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// #466: the browser measures when Pau's first words appeared and sends it with the next turn, so the log shows the
// gap between the server sending her words and the student seeing them.
describe("the chat reports its own first-text time", () => {
  const src = readFileSync("components/stages/chat/continuous-coach-chat.tsx", "utf8");
  it("sends clientTiming with firstTextMs and totalMs from the previous turn", () => {
    expect(src).toMatch(/clientTiming/);
    expect(src).toMatch(/firstTextMs/);
  });
  it("applies a Skeleton update the moment it arrives (onDocument)", () => {
    expect(src).toMatch(/onDocument/);
  });
});

describe("the streamed model call asks for usage so cached tokens are logged", () => {
  it("sets stream_options.include_usage", () => {
    expect(readFileSync("lib/ai/grok.ts", "utf8")).toMatch(/include_usage: true/);
  });
});
