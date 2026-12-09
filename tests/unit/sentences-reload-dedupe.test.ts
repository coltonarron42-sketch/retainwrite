import { describe, expect, it } from "vitest";
import { commitSentence, sentencesFromStoredProse } from "@/lib/drafting/sentences";

describe("draft sentence reload dedupe (#290)", () => {
  const line = "That is why people still remember it today.";

  it("does not stack the same sentence twice on commit", () => {
    const once = commitSentence([], line);
    expect(commitSentence(once, line)).toEqual([line]);
  });

  it("drops back-to-back duplicates when hydrating stored prose", () => {
    const prose = `${line} ${line}`;
    expect(sentencesFromStoredProse(prose)).toEqual([line]);
  });
});