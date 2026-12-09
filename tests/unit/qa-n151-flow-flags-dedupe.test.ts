import { describe, expect, it } from "vitest";
import { comesFromCitationCoachLine, coachDisplayTitleForReading, draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { dedupeFlowFlags } from "@/lib/flow-checks/progress";
import type { FlowFlag, LocatedSentence } from "@/lib/flow-checks/types";

describe("QA n=151 flow flag dedupe", () => {
  it("keeps one comes-from flag per sentence and one section reference flag per section", () => {
    const suicide = "One large depression study found no difference in suicide rates.";
    const sentences: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: suicide,
      },
    ];
    const duped: FlowFlag[] = [
      {
        id: "citation_claim:body1:0",
        type: "citation_claim",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: "That sounds like it comes from Ethics Article. Consider citing it",
      },
      {
        id: "citation_claim:body1:0:dup",
        type: "citation_claim",
        sectionKey: "body1",
        sentenceIndex: 0,
        reason: "That sounds like it comes from Ethics Article. Consider citing it again",
      },
      {
        id: "citation_claim:section:intro",
        type: "citation_claim",
        sectionKey: "intro",
        sentenceIndex: 0,
        reason: "This section follows your reference material pretty closely",
      },
      {
        id: "citation_claim:section:intro:dup",
        type: "citation_claim",
        sectionKey: "intro",
        sentenceIndex: 0,
        reason: "This section follows your reference material pretty closely (duplicate)",
      },
    ];
    const out = dedupeFlowFlags(duped, sentences);
    expect(out.filter((f) => f.type === "citation_claim" && f.id.startsWith("citation_claim:body1"))).toHaveLength(1);
    expect(out.filter((f) => f.id.startsWith("citation_claim:section:intro"))).toHaveLength(1);
  });

  it("buildCitationCoachingFlags does not double-emit the same sentence claim", () => {
    const sentence = suicideSentence();
    const rows: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: sentence,
      },
      {
        globalIndex: 1,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 1,
        text: sentence,
      },
    ];
    const flags = buildCitationCoachingFlags({
      sentences: rows,
      paperText: rows.map((row) => row.text).join(" "),
      readings: [{ title: "ethics article on depression", author: "A. Author", year: "2020" }],
      sourceTexts: new Map([
        ["ethics article on depression", `${sentence} The ethics article on depression discusses suicide rates in trials.`],
      ]),
      citationStyle: "APA 7",
      requirements: null,
    });
    const sentenceClaims = flags.filter((f) => f.type === "citation_claim" && !f.id.startsWith("citation_claim:section:"));
    expect(sentenceClaims.length).toBeLessThanOrEqual(1);
  });
});

describe("QA n=151 citation coach copy", () => {
  it("uses display title case and no extra period before Consider when title ends with ?", () => {
    expect(coachDisplayTitleForReading({ title: "are placebo-controlled studies ethical?" })).toBe(
      "Are Placebo-Controlled Studies Ethical?",
    );
    expect(comesFromCitationCoachLine("Are Placebo-Controlled Studies Ethical?")).toBe(
      "That sounds like it comes from Are Placebo-Controlled Studies Ethical? Consider citing it — want help?",
    );
    const coach = draftCitationCoachMessage({
      sentence: "A separate student sentence with no overlapping quote phrase here.",
      readings: [{ title: "are placebo-controlled studies ethical?", author: "Eric Cadesky", year: "2001" }],
      sourceTexts: new Map([
        [
          "are placebo-controlled studies ethical?",
          "Researchers debated whether placebo-controlled studies are ethical when treatments exist.",
        ],
      ]),
      citationStyle: "APA 7",
    });
    expect(coach).toBeNull();
    expect(comesFromCitationCoachLine("Are Placebo-Controlled Studies Ethical?")).not.toMatch(/\?\./);
  });
});

function suicideSentence() {
  return "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";
}