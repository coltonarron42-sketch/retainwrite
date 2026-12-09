import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { sourceTextMap } from "@/lib/flow-checks/source-text";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");
const kingBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/king_letter_upenn.txt", "utf8");

const paperATitle = "Are Placebo-Controlled Studies Ethical in Psychiatric Research";
const paperAReadings = [{ title: paperATitle, author: "Eric Cadesky", year: "2001", url: "https://mjm.mcgill.ca/article/view/764" }];

const kingTitle = "Letter from Birmingham Jail";
const paperBReadings = [{ title: kingTitle, author: "Martin Luther King Jr.", year: "1963" }];

const suicideSentence =
  "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";
const cadeskySaysSentence =
  "Cadesky also says that informed consent is how a patient's autonomy gets respected.";
const kingQuote = "Injustice anywhere is a threat to justice everywhere.";

describe("QA n=136 citation coaching replay", () => {
  it("nudges the uncited suicide-rates sentence on paper A when Cadesky text is loaded", () => {
    const sourceTexts = sourceTextMap({ [paperATitle]: cadeskyBody });
    expect(
      draftCitationCoachMessage({
        sentence: suicideSentence,
        readings: paperAReadings,
        sourceTexts,
        citationStyle: "APA 7",
      }),
    ).toMatch(/cite|Cadesky/i);
  });

  it("does not nudge author-attributed Cadesky says sentence", () => {
    expect(
      draftCitationCoachMessage({
        sentence: cadeskySaysSentence,
        readings: paperAReadings,
        sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
        citationStyle: "APA 7",
      }),
    ).toBeNull();
  });

  it("nudges King's uncited letter quote when source text is present", () => {
    expect(
      draftCitationCoachMessage({
        sentence: kingQuote,
        readings: paperBReadings,
        sourceTexts: sourceTextMap({ [kingTitle]: kingBody }),
        citationStyle: "MLA 9",
      }),
    ).toMatch(/cite|Birmingham|King/i);
  });

  it("weather sentence stays quiet", () => {
    expect(
      draftCitationCoachMessage({
        sentence: "The weather in Toronto is cold in February.",
        readings: paperAReadings,
        sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
        citationStyle: "APA 7",
      }),
    ).toBeNull();
  });

  it("flags the suicide sentence in flow, not the Cadesky says line", () => {
    const sentences: LocatedSentence[] = [suicideSentence, cadeskySaysSentence].map((text, sentenceIndex) => ({
      globalIndex: sentenceIndex,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex,
      text,
    }));
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: sentences.map((s) => s.text).join(" "),
      readings: paperAReadings,
      sourceTexts: sourceTextMap({ [paperATitle]: cadeskyBody }),
      citationStyle: "APA 7",
      requirements: null,
    });
    const claims = flags.filter((f) => f.type === "citation_claim");
    expect(claims.some((f) => f.sentenceIndex === 0)).toBe(true);
    expect(claims.some((f) => f.sentenceIndex === 1)).toBe(false);
  });

  it("flags King's injustice quote in flow for paper B", () => {
    const sentences: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: kingQuote,
      },
    ];
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: kingQuote,
      readings: paperBReadings,
      sourceTexts: sourceTextMap({ [kingTitle]: kingBody }),
      citationStyle: "MLA 9",
      requirements: null,
    });
    expect(flags.filter((f) => f.type === "citation_claim")).toHaveLength(1);
  });
});