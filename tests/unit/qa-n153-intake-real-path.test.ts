import { describe, expect, it } from "vitest";
import { formattingSourceDropdownTitles } from "@/lib/flow-checks/formatting";
import { clientFormattingSummary } from "@/lib/flow-checks/session-view";
import { coachDisplayTitleForReading } from "@/lib/coaching/citation-coaching";
import { sourceDisplayTitle } from "@/lib/intake/source-check-label";
import { pasteOffers, stage1Log } from "@/lib/coaching/chat-log";

describe("QA n=153 titles and dropdown", () => {
  it("proper-cases an all-lowercase scholarly title and leaves a host label alone", () => {
    expect(
      sourceDisplayTitle({
        title: "are placebo-controlled studies ethical in psychiatric research?",
        cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
        url: "https://example.com/cadesky",
      }),
    ).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(
      coachDisplayTitleForReading(
        { title: "are placebo-controlled studies ethical in psychiatric research?", url: "https://example.com/cadesky" },
        {
          "https://example.com/cadesky": {
            url: "https://example.com/cadesky",
            cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
          },
        },
      ),
    ).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(sourceDisplayTitle({ title: "example.com/nope-404-xyz", url: "https://example.com/nope-404-xyz" })).toBe(
      "example.com/nope-404-xyz",
    );
  });

  it("lists only the student's saved sources, not sheet bibliography titles", () => {
    const readings = [
      { title: "Are placebo-controlled studies ethical in psychiatric research?", url: "https://a.test/1", origin: "manual" as const },
      { title: "The ethical use of placebo controls in clinical research: the Declaration of Helsinki.", url: "https://b.test/2", origin: "manual" as const },
      { title: "example.com/nope-404-xyz", url: "https://example.com/nope-404-xyz", origin: "manual" as const },
      { title: "Cruel and unusual treatment", origin: "extracted_title" as const },
      { title: "A Comment on La Vaque and Rossiter", origin: "extracted_title" as const },
    ];
    const titles = formattingSourceDropdownTitles(readings, {
      "https://a.test/1": {
        url: "https://a.test/1",
        cacheTitle: "Are Placebo-Controlled Studies Ethical in Psychiatric Research?",
      },
    });
    expect(titles).toHaveLength(3);
    expect(titles).not.toContain("Cruel and unusual treatment");
    expect(titles).not.toContain("A Comment on La Vaque and Rossiter");
    expect(titles[0]).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(titles[2]).toBe("example.com/nope-404-xyz");
    const summary = clientFormattingSummary({
      v: 1,
      at: 0,
      sectionHashes: {},
      paper: {} as never,
      bibliography: [
        { readingTitle: "Cruel and unusual treatment", line: "x", needsDetails: false },
        ...readings.map((row) => ({ readingTitle: row.title, line: "y", needsDetails: false })),
      ],
      missingDetails: ["Cruel and unusual treatment", "A Comment on La Vaque and Rossiter"],
      insertedCitations: [],
      readingTitles: titles,
      savedReadings: readings,
    });
    expect(summary.readingTitles).toEqual(titles);
  });

  it("does not offer Paste into the assignment for a short confirm", () => {
    const log = stage1Log({
      assignment: "Discuss whether placebo controls are ethical in psychiatric research today.",
      turns: [
        { role: "pau", paras: ["In plain words, here's what it's asking. If anything's off, just tell me."] },
        { role: "student", text: "looks good" },
      ],
    });
    expect(pasteOffers(log, 1).some((offer) => offer.field === "assignment")).toBe(false);
  });
});
