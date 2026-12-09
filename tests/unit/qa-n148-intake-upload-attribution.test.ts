import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  coachDisplayTitleForReading,
  draftCitationCoachMessage,
} from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { intakeSourceCheckParas } from "@/lib/intake/source-check-copy";
import { sourceTextMap } from "@/lib/flow-checks/source-text";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");
const laVaqueBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/la_vaque_2001.txt", "utf8");

const cadeskyReading = {
  title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
  author: "Eric Cadesky",
  year: "2001",
};
const laVaqueReading = {
  title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki.",
  author: "T. J. La Vaque and T. Rossiter",
  year: "2001",
};

const suicideSentence =
  "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";

describe("QA n=148 intake PDF upload", () => {
  it("warns on short upload text without blocking readable_full", () => {
    const entry: IntakeSourceCheckEntry = {
      url: "https://example.com/x",
      status: "readable_full",
      via: "upload",
      charCount: 89,
      cacheTitle: "example.com/x",
      checkedAt: new Date().toISOString(),
    };
    const line = intakeSourceCheckParas([entry])[0] ?? "";
    expect(line).toMatch(/very short/i);
    expect(line).toMatch(/89 characters/);
  });

  it("uploadPdfForSourceUrl checks res.ok and avoids fake success copy", () => {
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toMatch(/if \(!res\.ok\)/);
    expect(confirm).toMatch(/sc\.check\.status !== "readable_full"/);
    expect(confirm).toMatch(/Nice — I've got the PDF/);
    expect(confirm).not.toMatch(/sc\?\.paras \?\? \[`Nice, I've got the PDF for that source\.`\]/);
  });

  it("shows Upload another source for the whole intake confirm card", () => {
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toMatch(/showGenericSourceUpload[\s\S]*Upload another source/);
    expect(confirm).toMatch(/const showGenericSourceUpload = confirmLabel !== BEGIN_COACHING/);
  });
});

describe("QA n=148 citation attribution", () => {
  it("prefers Cadesky full text over La Vaque summary for suicide-rates sentence", () => {
    const sourceTexts = sourceTextMap({
      [cadeskyReading.title]: cadeskyBody,
      [laVaqueReading.title]: laVaqueBody,
    });
    const coach = draftCitationCoachMessage({
      sentence: suicideSentence,
      readings: [cadeskyReading, laVaqueReading],
      sourceTexts,
      citationStyle: "APA 7",
    });
    expect(coach).toMatch(/Cadesky|placebo-controlled studies ethical/i);
    expect(coach).not.toMatch(/Helsinki/i);
  });

  it("coach title strips trailing period before 'Consider citing it'", () => {
    const reading = { title: "The Declaration of Helsinki." };
    const title = coachDisplayTitleForReading(reading);
    const line = `That sounds like it comes from ${title}. Consider citing it — want help?`;
    expect(title).not.toMatch(/\.\s*$/);
    expect(line).not.toMatch(/Helsinki\.\./i);
    expect(line).toMatch(/Consider citing it/);
  });

  it("does not attribute an unrelated sentence to Cadesky or La Vaque", () => {
    const sourceTexts = sourceTextMap({
      [cadeskyReading.title]: cadeskyBody,
      [laVaqueReading.title]: laVaqueBody,
    });
    const cafeteria =
      "The cafeteria served surprisingly good pasta, and students lined up before the philosophy lecture.";
    expect(
      draftCitationCoachMessage({
        sentence: cafeteria,
        readings: [cadeskyReading, laVaqueReading],
        sourceTexts,
        citationStyle: "APA 7",
      }),
    ).toBeNull();
    const sentences: LocatedSentence[] = [cafeteria].map((text, sentenceIndex) => ({
      globalIndex: sentenceIndex,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex,
      text,
    }));
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: cafeteria,
      readings: [cadeskyReading, laVaqueReading],
      sourceTexts,
      citationStyle: "APA 7",
      requirements: null,
    });
    expect(flags.some((f) => f.type === "citation_claim")).toBe(false);
  });

  it("does not flag suicide sentence when only La Vaque summary is loaded", () => {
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
      readings: [cadeskyReading, laVaqueReading],
      sourceTexts: sourceTextMap({ [laVaqueReading.title]: laVaqueBody }),
      citationStyle: "APA 7",
      requirements: null,
    });
    expect(flags.some((f) => f.type === "citation_claim" && /Helsinki/i.test(f.reason))).toBe(false);
  });
});