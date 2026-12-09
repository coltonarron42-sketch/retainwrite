import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { sourceTextMap } from "@/lib/flow-checks/source-text";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");

const paperATitle = "Are Placebo-Controlled Studies Ethical in Psychiatric Research";
const paperAReadings = [{ title: paperATitle, author: "Eric Cadesky", year: "2001", url: "https://mjm.mcgill.ca/article/view/764" }];
const suicideSentence =
  "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";

describe("QA n=137 source text replay (fixture bodies)", () => {
  it("nudges suicide-rates sentence in drafting when real Cadesky text is loaded", () => {
    expect(
      draftCitationCoachMessage({
        sentence: suicideSentence,
        readings: paperAReadings,
        sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
        citationStyle: "APA 7",
      }),
    ).toMatch(/cite|Cadesky|fluoxetine/i);
  });

  it("flags suicide sentence in flow and keeps weather quiet", () => {
    const sentences: LocatedSentence[] = [suicideSentence].map((text, sentenceIndex) => ({
      globalIndex: sentenceIndex,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex,
      text,
    }));
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: suicideSentence,
      readings: paperAReadings,
      sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
      citationStyle: "APA 7",
      requirements: null,
    });
    expect(flags.some((f) => f.type === "citation_claim")).toBe(true);
    expect(
      draftCitationCoachMessage({
        sentence: "The weather in Toronto is cold in February.",
        readings: paperAReadings,
        sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
        citationStyle: "APA 7",
      }),
    ).toBeNull();
  });
});

describe("QA n=137 live source fetch (optional)", () => {
  it("loads real bodies for Cadesky + La Vaque URLs when RUN_LIVE_SOURCE_FETCH=1", async () => {
    if (process.env.RUN_LIVE_SOURCE_FETCH !== "1") return;
    const { loadSourceTextForUrl } = await import("@/lib/flow-checks/source-text-loader");
    const cadesky = await loadSourceTextForUrl("https://mjm.mcgill.ca/article/view/764", { timeoutMs: 45_000 });
    const lavaque = await loadSourceTextForUrl("https://pubmed.ncbi.nlm.nih.gov/11387859/", { timeoutMs: 15_000 });
    expect(cadesky).toMatch(/Although the general use of placebos/i);
    expect(cadesky).toMatch(/fluoxetine|autonomy/i);
    expect(lavaque).toMatch(/suicide|placebo|fluoxetine/i);
  });
});