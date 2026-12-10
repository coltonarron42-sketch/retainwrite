import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  describeSentenceLengthVariation,
  sentenceLengthCoefficientOfVariation,
} from "@/lib/ai-checker/sentence-length-cv";
import { computeWritingSignals } from "@/lib/ai-checker/writing-signals";

describe("sentence length coefficient of variation", () => {
  it("uses population stddev divided by mean with zero-mean guard", () => {
    expect(sentenceLengthCoefficientOfVariation([])).toBe(0);
    expect(sentenceLengthCoefficientOfVariation([0, 0, 0])).toBe(0);
    expect(sentenceLengthCoefficientOfVariation([5, 5, 5, 5])).toBe(0);
    const cv = sentenceLengthCoefficientOfVariation([2, 4, 6, 8]);
    expect(cv).toBeCloseTo(Math.sqrt(5) / 5, 6);
  });

  it("labels rhythm chart axes in the UI and email", () => {
    const chart = readFileSync("components/ai-checker/sentence-length-chart.tsx", "utf8");
    expect(chart).toContain("data-ai-checker-chart-x-label");
    expect(chart).toContain("data-ai-checker-chart-y-label");
    const email = readFileSync("lib/ai-checker/report-email-html.ts", "utf8");
    expect(email).toContain("RHYTHM_CHART_Y_LABEL");
    expect(email).toContain("RHYTHM_CHART_X_LABEL");
  });

  it("describes variation in plain language, not CV jargon", () => {
    expect(describeSentenceLengthVariation(0.1)).toMatch(/stay fairly similar/i);
    const report = computeWritingSignals(
      Array.from(
        { length: 12 },
        (_, i) =>
          `Paragraph ${Math.floor(i / 3) + 1}: Sentence ${i + 1} adds enough words about schools and sleep to score signals fairly.`,
      ).join(" "),
    );
    const sentenceSignal = report.signals.find((row) => row.id === "sentence_length_variance");
    expect(sentenceSignal?.detail).not.toMatch(/\bCV\b/i);
    expect(sentenceSignal?.detail).toMatch(/sentence lengths/i);
    const tone = report.signals.find((row) => row.id === "tone_consistency");
    if (tone && tone.scorePercent < 40) {
      expect(tone.detail).toMatch(/steady/i);
      expect(tone.detail).not.toMatch(/shifts noticeably/i);
    }
  });
});