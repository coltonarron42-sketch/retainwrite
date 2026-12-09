import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dedupeReadingTitlesForDropdown } from "@/lib/flow-checks/formatting";
import { clientFormattingSummary } from "@/lib/flow-checks/session-view";
import { intakeSourceCheckDisplayLabel } from "@/lib/intake/source-check-label";

describe("QA n=152 intake polish", () => {
  it("proper-cases intake source check labels for nudge buttons", () => {
    const label = intakeSourceCheckDisplayLabel({
      url: "https://example.com/cadesky",
      cacheTitle: "are placebo-controlled studies ethical in psychiatric research?",
    });
    expect(label).toMatch(/^Are Placebo/);
    expect(label).not.toBe("are placebo-controlled studies ethical in psychiatric research?");
  });

  it("dedupes formatting source dropdown titles by URL then normalized title", () => {
    const readings = [
      { title: "Are Placebo-Controlled Studies Ethical", url: "https://a.test/1" },
      { title: "are placebo-controlled studies ethical", url: "https://a.test/1" },
      { title: "The Declaration of Helsinki.", url: "https://b.test/2" },
      { title: "The Declaration of Helsinki", url: "https://b.test/2" },
      { title: "Third Source", url: "https://c.test/3" },
    ];
    expect(dedupeReadingTitlesForDropdown(readings)).toHaveLength(3);
    const fmt = clientFormattingSummary({
      v: 1,
      at: 0,
      sectionHashes: {},
      paper: {} as never,
      bibliography: readings.map((r) => ({ readingTitle: r.title, line: "x", needsDetails: false })),
      missingDetails: readings.map((r) => r.title),
      insertedCitations: readings.map((r) => ({
        readingTitle: r.title,
        sectionKey: "intro",
        sentenceIndex: 0,
      })),
      savedReadings: readings,
    });
    expect(fmt.readingTitles).toHaveLength(3);
  });

  it("confirms on short approvals at the read-back step instead of paste-hold", () => {
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toMatch(/currentAsk === "sources"[\s\S]*setPasteHeld\(true\)/);
    expect(confirm).toMatch(/confirmLabel !== BEGIN_COACHING[\s\S]*void onConfirm\(\)/);
  });
});