import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { isLowQualitySourceText } from "@/lib/flow-checks/source-text-quality";
import {
  fetchPubMedAbstract,
  loadSourceTextForUrl,
  ojsPdfHrefFromHtml,
  pubmedIdFromUrl,
} from "@/lib/flow-checks/source-text-loader";
import { loadSourceTextsForReadings } from "@/lib/flow-checks/source-text";

const cadeskyLanding = readFileSync("tests/fixtures/qa-n137/cadesky_ojs_landing.html", "utf8");
const pubmedWall = readFileSync("tests/fixtures/qa-n137/pubmed_cookie_wall.html", "utf8");
const laVaqueAbstract = readFileSync("tests/fixtures/qa-n137/la_vaque_efetch_abstract.txt", "utf8");
const cadeskyArticle = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");

describe("source text quality", () => {
  it("rejects cookie-wall CSS and OJS nav-only landing pages", () => {
    expect(isLowQualitySourceText(pubmedWall)).toBe(true);
    expect(isLowQualitySourceText(cadeskyLanding.replace(/<[^>]+>/g, " "))).toBe(true);
    expect(isLowQualitySourceText(cadeskyArticle)).toBe(false);
    expect(isLowQualitySourceText(laVaqueAbstract)).toBe(false);
  });
});

describe("source text loader", () => {
  it("finds OJS PDF href on article view pages", () => {
    const html = `${cadeskyLanding}<a href="/article/view/764/921/pdf">PDF</a>`;
    expect(ojsPdfHrefFromHtml(html, "https://mjm.mcgill.ca/article/view/764")).toBe(
      "https://mjm.mcgill.ca/article/view/764/921/pdf",
    );
  });

  it("uses PubMed efetch instead of cookie-wall HTML", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("efetch.fcgi")) {
        return new Response(laVaqueAbstract, { status: 200 });
      }
      return new Response(pubmedWall, { status: 200 });
    }) as typeof fetch;
    const text = await loadSourceTextForUrl("https://pubmed.ncbi.nlm.nih.gov/11387859/", { fetchImpl });
    expect(text).toMatch(/fluoxetine/i);
    expect(text).toMatch(/suicide/i);
    expect(pubmedIdFromUrl("https://pubmed.ncbi.nlm.nih.gov/11387859/")).toBe("11387859");
    expect(fetchImpl).toHaveBeenCalled();
    expect(await fetchPubMedAbstract("11387859", fetchImpl)).toMatch(/placebo/i);
  });

  it("follows OJS PDF link when landing HTML is junk", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.4\n"); // force HTML fallback in test via strip
    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/article/view/764/921/pdf")) {
        return new Response(cadeskyArticle, { status: 200, headers: { "content-type": "text/plain" } });
      }
      return new Response(`${cadeskyLanding}<a href="/article/view/764/921/pdf">PDF</a>`, { status: 200 });
    }) as typeof fetch;
    const text = await loadSourceTextForUrl("https://mjm.mcgill.ca/article/view/764", { fetchImpl });
    expect(text).toMatch(/fluoxetine/i);
    expect(text).toMatch(/autonomy/i);
    expect(isLowQualitySourceText(text!)).toBe(false);
    void pdfBytes;
  });

  it("replaces bad cache entries on next load", async () => {
    const title = "Are Placebo-Controlled Studies Ethical in Psychiatric Research";
    const junk = cadeskyLanding.replace(/<[^>]+>/g, " ");
    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/921/pdf")) {
        return new Response(cadeskyArticle, { status: 200, headers: { "content-type": "text/plain" } });
      }
      return new Response(`${cadeskyLanding}<a href="/article/view/764/921/pdf">PDF</a>`, { status: 200 });
    }) as typeof fetch;
    vi.stubGlobal("fetch", fetchImpl);
    const merged = await loadSourceTextsForReadings({
      readings: [{ title, url: "https://mjm.mcgill.ca/article/view/764" }],
      cache: { [title]: junk },
      fetchTimeoutMs: 5000,
    });
    expect(merged[title]).toMatch(/fluoxetine/i);
    expect(isLowQualitySourceText(merged[title]!)).toBe(false);
    expect(fetchImpl).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});