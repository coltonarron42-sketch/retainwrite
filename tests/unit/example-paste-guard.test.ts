import { describe, expect, it } from "vitest";
import { OFF_TOPIC_COACHING_EXAMPLES } from "@/lib/flow-checks/coaching-pattern";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";

const example = OFF_TOPIC_COACHING_EXAMPLES.thesis_support;

describe("textMatchesCoachingExample", () => {
  it("allows a short common fragment that appears inside the example", () => {
    expect(textMatchesCoachingExample("because the", [example])).toBe(false);
    expect(textMatchesCoachingExample("Because the", [example])).toBe(false);
  });

  it("blocks a pasted chunk of five or more words from the example", () => {
    const chunk = "Because the river flooded the lower trail";
    expect(chunk.split(/\s+/).length).toBeGreaterThanOrEqual(5);
    expect(textMatchesCoachingExample(chunk, [example])).toBe(true);
  });

  it("still blocks an exact copy of the full example", () => {
    expect(textMatchesCoachingExample(example, [example])).toBe(true);
  });
});