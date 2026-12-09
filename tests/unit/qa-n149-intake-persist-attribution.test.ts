import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { sourceTextMap } from "@/lib/flow-checks/source-text";
import type { LocatedSentence } from "@/lib/flow-checks/types";
import { sourceTextStorageKeyForUrl } from "@/lib/intake/source-text-storage";
import { dedupeProvidedReadings } from "@/lib/stage1/reading-merge";
import { titleFromGenericSourceUpload } from "@/lib/stage1/generic-source-upload-title";

const cadeskyFull = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");
const cadeskySuicideIdx = cadeskyFull.toLowerCase().indexOf("no difference in suicide rate");
const cadeskyAbstract =
  cadeskySuicideIdx >= 0
    ? cadeskyFull.slice(Math.max(0, cadeskySuicideIdx - 700), cadeskySuicideIdx + 450)
    : cadeskyFull.slice(0, 4000);
const laVaqueAbstract = readFileSync("tests/fixtures/qa-prod-cit128/sources/la_vaque_2001.txt", "utf8");

const cadeskyReading = {
  title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research",
  author: "Eric Cadesky",
  year: "2001",
  url: "https://mjm.mcgill.ca/article/view/764",
};
const laVaqueReading = {
  title: "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki.",
  author: "T. J. La Vaque and T. Rossiter",
  year: "2001",
  url: "https://pubmed.ncbi.nlm.nih.gov/11387859/",
};

const laVaqueUpload90 =
  "Short PDF extract with placebo wording only; no suicide or fluoxetine terms in this upload.";

const suicideSentence =
  "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";

const cafeteriaSentence =
  "The cafeteria served surprisingly good pasta before the philosophy lecture on placebo ethics.";

function qa149SourceTexts() {
  return sourceTextMap(
    {
      [sourceTextStorageKeyForUrl(laVaqueReading.url)]: laVaqueUpload90,
      [laVaqueReading.title]: laVaqueAbstract,
      [cadeskyReading.title]: cadeskyAbstract,
    },
    [cadeskyReading, laVaqueReading],
  );
}

describe("QA n=149 upload persistence and UI", () => {
  it("dedupes saved sources by URL then cleaned title", () => {
    const out = dedupeProvidedReadings([
      { title: "La Vaque Helsinki", url: laVaqueReading.url, origin: "manual" },
      { title: "La Vaque, duplicate", url: laVaqueReading.url, origin: "manual" },
      { title: "Are Placebo-Controlled Studies Ethical in Psychiatric Research", origin: "manual" },
      { title: "are placebo-controlled studies ethical in psychiatric research", origin: "manual" },
    ]);
    expect(out.filter((r) => r.url === laVaqueReading.url)).toHaveLength(1);
    expect(out.filter((r) => /placebo-controlled studies ethical/i.test(r.title ?? ""))).toHaveLength(1);
  });

  it("names generic uploads from PDF title metadata or filename", () => {
    const title = titleFromGenericSourceUpload(
      new File(["x"], "helsinki-ethics.pdf", { type: "application/pdf" }),
      { ok: true, kind: "pdf", text: "body", method: "pdf_text", documentTitle: "Declaration of Helsinki Ethics" },
    );
    expect(title).toBe("Declaration of Helsinki Ethics");
    const fromName = titleFromGenericSourceUpload(
      new File(["x"], "my-source.pdf", { type: "application/pdf" }),
      { ok: true, kind: "pdf", text: "First sentence should not become title.", method: "pdf_text" },
    );
    expect(fromName).toBe("my-source");
    expect(
      titleFromGenericSourceUpload(
        new File(["x"], "Qa149_long.pdf", { type: "application/pdf" }),
        { ok: true, kind: "pdf", text: "body", method: "pdf_text" },
      ),
    ).toBe("Qa149 long");
    const fromUntitled = titleFromGenericSourceUpload(
      new File(["x"], "real-source.pdf", { type: "application/pdf" }),
      { ok: true, kind: "pdf", text: "body", method: "pdf_text", documentTitle: "Microsoft Word - Draft" },
    );
    expect(fromUntitled).toBe("real-source");
  });

  it("shows generic upload for the whole intake confirm card", () => {
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toMatch(/showGenericSourceUpload/);
    expect(confirm).toMatch(/const showGenericSourceUpload = true/);
  });

  it("filters per-source upload buttons to sources that still need a PDF", () => {
    const ui = readFileSync("components/stages/stage1/intake-source-pdf-uploads.tsx", "utf8");
    expect(ui).toContain("intakeSourceChecksNeedingPdf(entries)");
  });
});

describe("QA n=149 attribution with La Vaque upload vs Cadesky abstract", () => {
  const sourceTexts = qa149SourceTexts();
  const readings = [cadeskyReading, laVaqueReading];

  it("attributes suicide-rates sentence to Cadesky, not La Vaque", () => {
    const coach = draftCitationCoachMessage({
      sentence: suicideSentence,
      readings,
      sourceTexts,
      citationStyle: "APA 7",
    });
    expect(typeof coach).toBe("string");
    expect(coach as string).toMatch(/Cadesky|placebo-controlled studies ethical/i);
    expect(coach as string).not.toMatch(/Helsinki|La Vaque/i);
  });

  it("attributes a sleep sentence to the source that mentions sleep, not a unrelated source", () => {
    const sleepReading = {
      title: "Sleep Facilitates Vocabulary Learning in Adults",
      author: "A. M. Walker",
      year: "2017",
    };
    const diningReading = {
      title: "Campus Dining Satisfaction Survey",
      author: "J. Kim",
      year: "2020",
    };
    const sleepSentence =
      "Students who slept eight hours recalled more vocabulary words than those who stayed awake all night.";
    const sourceTexts = sourceTextMap({
      [sleepReading.title]:
        "Sleep after learning strengthens memory consolidation. Participants who slept eight hours showed better vocabulary recall than peers who remained awake overnight.",
      [diningReading.title]:
        "The campus dining hall survey measured meal satisfaction, line speed, and vegetarian menu options across three semesters.",
    });
    const coach = draftCitationCoachMessage({
      sentence: sleepSentence,
      readings: [sleepReading, diningReading],
      sourceTexts,
      citationStyle: "APA 7",
    });
    expect(typeof coach).toBe("string");
    expect(coach as string).toMatch(/Sleep Facilitates Vocabulary|Walker/i);
    expect(coach as string).not.toMatch(/Dining Satisfaction|Kim/i);
  });

  it("does not credit an unrelated cafeteria sentence", () => {
    expect(
      draftCitationCoachMessage({
        sentence: cafeteriaSentence,
        readings,
        sourceTexts,
        citationStyle: "APA 7",
      }),
    ).toBeNull();
    const sentences: LocatedSentence[] = [cafeteriaSentence].map((text, sentenceIndex) => ({
      globalIndex: sentenceIndex,
      sectionKey: "body1",
      sectionTitle: "Body",
      sectionKind: "body",
      sentenceIndex,
      text,
    }));
    const flags = buildCitationCoachingFlags({
      sentences,
      paperText: cafeteriaSentence,
      readings,
      sourceTexts,
      citationStyle: "APA 7",
      requirements: null,
    });
    expect(flags.some((f) => f.type === "citation_claim")).toBe(false);
  });
});