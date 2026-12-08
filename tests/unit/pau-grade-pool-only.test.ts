import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CURATED_OFF_TOPIC_COACHING_POOL,
  isCuratedCoachingPoolSentence,
} from "@/lib/flow-checks/coaching-pattern";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";

const modelLeakedAdvice =
  "Practice summarizing your favorite sports team's season highlights in three bullet points…";

describe("Pau grade pool-only improvement examples #265", () => {
  it("every curated pool sentence is declarative and passes validation", () => {
    expect(CURATED_OFF_TOPIC_COACHING_POOL.length).toBeGreaterThanOrEqual(5);
    for (const sentence of CURATED_OFF_TOPIC_COACHING_POOL) {
      expect(isCuratedCoachingPoolSentence(sentence)).toBe(true);
    }
  });

  it("ignores model advice lines and returns only pool sentences", () => {
    expect(CURATED_OFF_TOPIC_COACHING_POOL).not.toContain(modelLeakedAdvice);
    const hint = improvementHintForSection({
      kind: "conclusion",
      thesis: "Schools should start later.",
      sentences: [],
      sectionIndex: 0,
    });
    expect(hint.exampleSentence).not.toMatch(/^practice summarizing/i);
    expect(hint.exampleSentence).not.toBe(modelLeakedAdvice);
    expect(CURATED_OFF_TOPIC_COACHING_POOL).toContain(hint.exampleSentence);
    expect(readFileSync("lib/server/pau-grade/run-grade.ts", "utf8")).not.toContain("improvementExample");
    expect(readFileSync("lib/pau-grade/improvement-hint.ts", "utf8")).not.toContain("modelExample");
  });
});