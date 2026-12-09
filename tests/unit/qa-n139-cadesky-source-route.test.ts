import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { draftCitationCoachMessage } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import { loadSourceTextsForReadings } from "@/lib/flow-checks/source-text";
import { loadSourceTextForUrl } from "@/lib/flow-checks/source-text-loader";
import { sourceTextMap } from "@/lib/flow-checks/source-text";
import type { LocatedSentence } from "@/lib/flow-checks/types";

const cadeskyLanding = readFileSync("tests/fixtures/qa-n137/cadesky_ojs_landing.html", "utf8");
const cadeskyGalleyViewer = readFileSync("tests/fixtures/qa-n137/cadesky_ojs_galley_viewer.html", "utf8");
const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");

const extractPdfTextServer = vi.hoisted(() => vi.fn(async () => cadeskyBody));
vi.mock("@/lib/papers/pdf-extract-server", () => ({
  extractPdfTextServer,
}));

const paperATitle = "Are Placebo-Controlled Studies Ethical in Psychiatric Research";
const paperAReadings = [{ title: paperATitle, author: "Eric Cadesky", year: "2001", url: "https://mjm.mcgill.ca/article/view/764" }];

const decideSentence =
  "People should be able to decide for themselves whether to join a study that might give them a placebo, as long as they are fully informed.";
const suicideSentence =
  "One large depression study found no difference in suicide rates between people given a placebo and people given fluoxetine.";

describe("QA n=139 Vercel pdfjs bundle", () => {
  it("resolves pdfjs legacy build and standard fonts for outputFileTracingIncludes", () => {
    const require = createRequire(import.meta.url);
    const pdfEntry = require.resolve("pdfjs-dist/legacy/build/pdf.mjs");
    const pkgDir = dirname(require.resolve("pdfjs-dist/package.json"));
    expect(existsSync(pdfEntry)).toBe(true);
    expect(existsSync(join(pkgDir, "standard_fonts", "LiberationSans-Regular.ttf"))).toBe(true);
  });
});

describe("QA n=139 Cadesky OJS chain (fixtures)", () => {
  it("loads body text through landing → galley → download like citation-coach URL resolve", async () => {
    extractPdfTextServer.mockClear();
    const minPdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/article/download/764/557/2400")) {
        return new Response(minPdfBytes, { status: 200, headers: { "content-type": "application/pdf" } });
      }
      if (url.includes("/article/view/764/557")) {
        return new Response(cadeskyGalleyViewer, { status: 200 });
      }
      return new Response(`${cadeskyLanding}<a href="/article/view/764/557">Full text</a>`, { status: 200 });
    }) as typeof fetch;

    const text = await loadSourceTextForUrl("https://mjm.mcgill.ca/article/view/764", { fetchImpl });
    expect(text).toMatch(/fluoxetine/i);
    expect(extractPdfTextServer).toHaveBeenCalled();

    vi.stubGlobal("fetch", fetchImpl);
    const merged = await loadSourceTextsForReadings({
      readings: paperAReadings,
      cache: {},
      fetchTimeoutMs: 8_000,
    });
    expect(merged[paperATitle]).toMatch(/autonomy/i);
    vi.unstubAllGlobals();
  });

});

describe("QA n=139 coaching target ordering (Cadesky fixture)", () => {
  it("nudges suicide-rates sentence, not the decide-for-themselves line", () => {
    const sourceTexts = sourceTextMap({ [paperATitle]: cadeskyBody });
    expect(
      draftCitationCoachMessage({
        sentence: suicideSentence,
        readings: paperAReadings,
        sourceTexts,
        citationStyle: "APA 7",
      }),
    ).toMatch(/cite|Cadesky|fluoxetine/i);
    expect(
      draftCitationCoachMessage({
        sentence: decideSentence,
        readings: paperAReadings,
        sourceTexts,
        citationStyle: "APA 7",
      }),
    ).toBeNull();
  });

  it("flags suicide sentence in flow when both sentences appear in paper order", () => {
    const sentences: LocatedSentence[] = [decideSentence, suicideSentence].map((text, sentenceIndex) => ({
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
    expect(claims.some((f) => f.sentenceIndex === 1)).toBe(true);
    expect(claims.some((f) => f.sentenceIndex === 0)).toBe(false);
  });
});