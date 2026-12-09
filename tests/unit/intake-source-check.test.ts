import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  classifyIntakeSourceText,
  isReadableFullSourceText,
  runIntakeSourceCheckForUrl,
} from "@/lib/intake/source-check";
import { intakeSourceCheckParas } from "@/lib/intake/source-check-copy";

const cadeskyLanding = readFileSync("tests/fixtures/qa-n137/cadesky_ojs_landing.html", "utf8");
const cadeskyGalleyViewer = readFileSync("tests/fixtures/qa-n137/cadesky_ojs_galley_viewer.html", "utf8");
const cadeskyBody = readFileSync("tests/fixtures/qa-prod-cit128/sources/cadesky_2001_mjm.txt", "utf8");

const extractPdfTextServer = vi.hoisted(() => vi.fn(async () => cadeskyBody));
vi.mock("@/lib/papers/pdf-extract-server", () => ({
  extractPdfTextServer,
}));

describe("intake source check classify", () => {
  it("marks substantial article bodies as readable_full", () => {
    expect(classifyIntakeSourceText(cadeskyBody)).toBe("readable_full");
    expect(cadeskyBody.length).toBeGreaterThan(20_000);
  });

  it("does not mark a ~2k abstract as readable_full", () => {
    const abstractLike = `${"Background. Methods. Results. ".repeat(80)}Discussion and conclusion follow at length.`;
    expect(abstractLike.length).toBeGreaterThan(1_500);
    expect(abstractLike.length).toBeLessThan(6_000);
    expect(isReadableFullSourceText(abstractLike)).toBe(false);
    expect(classifyIntakeSourceText(abstractLike)).toBe("abstract_only");
  });

  it("marks tiny fetches as unreadable", () => {
    expect(classifyIntakeSourceText("404 Not Found")).toBe("unreadable");
  });
});

describe("intake source check per link", () => {
  it("MJM Cadesky link loads readable_full (~24k chars) via direct", async () => {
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

    const result = await runIntakeSourceCheckForUrl("https://mjm.mcgill.ca/article/view/764", { fetchImpl });
    expect(result.entry.status).toBe("readable_full");
    expect(result.entry.via).toBe("direct");
    expect(result.entry.charCount).toBeGreaterThan(20_000);
    expect(result.needsPdf).toBe(false);
  });

  it("PubMed abstract-only tries OA and becomes readable_full when OA text exists", async () => {
    const pubmedUrl = "https://pubmed.ncbi.nlm.nih.gov/11387859/";
    const abstractOnly = `${"Abstract. ".repeat(30)}Placebo trials raise ethical questions about consent and risk.`;
    const fullOa = cadeskyBody;

    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("eutils.ncbi.nlm.nih.gov")) {
        return new Response(
          JSON.stringify({
            result: {
              uids: ["11387859"],
              "11387859": {
                articleids: [
                  { idtype: "pubmed", value: "11387859" },
                  { idtype: "doi", value: "10.1001/jama.285.3.324" },
                ],
                pubdate: "2001",
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("api.unpaywall.org")) {
        return new Response(
          JSON.stringify({
            best_oa_location: { url_for_pdf: "https://example.org/oa/paper.pdf" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("example.org/oa/paper.pdf") || url.includes("/article/download/")) {
        return new Response(fullOa, { status: 200 });
      }
      if (url.includes("pubmed.ncbi.nlm.nih.gov")) {
        return new Response(`<html><body>${abstractOnly}</body></html>`, { status: 200 });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const result = await runIntakeSourceCheckForUrl(pubmedUrl, { fetchImpl });
    expect(result.entry.status).toBe("readable_full");
    expect(result.entry.via).toBe("unpaywall");
    expect(result.needsPdf).toBe(false);
  });

  it("PubMed with no OA stays abstract_only and asks for PDF", async () => {
    const abstractOnly = `${"Background. ".repeat(20)}Methods and results were recorded. Conclusion follows.`;
    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("api.unpaywall.org") || url.includes("api.openalex.org") || url.includes("semanticscholar.org")) {
        return new Response("{}", { status: 200 });
      }
      if (url.includes("eutils.ncbi.nlm.nih.gov")) {
        return new Response(JSON.stringify({ result: { uids: ["1"], "1": { pubdate: "2010" } } }), {
          status: 200,
        });
      }
      return new Response(`<html><body>${abstractOnly}</body></html>`, { status: 200 });
    }) as typeof fetch;

    const result = await runIntakeSourceCheckForUrl("https://pubmed.ncbi.nlm.nih.gov/99999999/", { fetchImpl });
    expect(result.entry.status).toBe("abstract_only");
    expect(result.needsPdf).toBe(true);
    const paras = intakeSourceCheckParas([result.entry]);
    expect(paras.join(" ")).toMatch(/upload the PDF/i);
  });

  it("bogus 404 link is unreadable with PDF request", async () => {
    const fetchImpl = vi.fn(async () => new Response("Not Found", { status: 404 })) as typeof fetch;
    const result = await runIntakeSourceCheckForUrl("https://example.invalid/no-article", { fetchImpl });
    expect(result.entry.status).toBe("unreadable");
    expect(result.needsPdf).toBe(true);
  });

  it("PubMed 12832241: PMC OA yields readable_full via pmc; no OA stays abstract_only", async () => {
    const pubmedUrl = "https://pubmed.ncbi.nlm.nih.gov/12832241/";
    const abstractPage = `${"Abstract. ".repeat(180)}${"Trial outcomes were measured. ".repeat(20)}`;
    expect(abstractPage.length).toBeGreaterThan(2_000);

    const fetchWithPmc = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("eutils.ncbi.nlm.nih.gov")) {
        return new Response(
          JSON.stringify({
            result: {
              uids: ["12832241"],
              "12832241": {
                articleids: [
                  { idtype: "pubmed", value: "12832241" },
                  { idtype: "pmc", value: "PMC123456" },
                  { idtype: "doi", value: "10.1001/example" },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("pmc.ncbi.nlm.nih.gov")) {
        return new Response(`<html><body>${cadeskyBody}</body></html>`, { status: 200 });
      }
      if (url.includes("pubmed.ncbi.nlm.nih.gov")) {
        return new Response(`<html><body>${abstractPage}</body></html>`, { status: 200 });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const withPmc = await runIntakeSourceCheckForUrl(pubmedUrl, { fetchImpl: fetchWithPmc });
    expect(withPmc.entry.status).toBe("readable_full");
    expect(withPmc.entry.via).toBe("pmc");
    expect(withPmc.needsPdf).toBe(false);

    const fetchNoOa = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("eutils.ncbi.nlm.nih.gov")) {
        return new Response(
          JSON.stringify({
            result: { uids: ["12832241"], "12832241": { articleids: [{ idtype: "pubmed", value: "12832241" }] } },
          }),
          { status: 200 },
        );
      }
      if (url.includes("api.unpaywall.org") || url.includes("api.openalex.org") || url.includes("semanticscholar.org")) {
        return new Response("{}", { status: 200 });
      }
      if (url.includes("pubmed.ncbi.nlm.nih.gov")) {
        return new Response(`<html><body>${abstractPage}</body></html>`, { status: 200 });
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;

    const noOa = await runIntakeSourceCheckForUrl(pubmedUrl, { fetchImpl: fetchNoOa });
    expect(noOa.entry.status).toBe("abstract_only");
    expect(noOa.entry.via).toBe("direct");
    expect(noOa.needsPdf).toBe(true);
  });

  it("uploaded PDF text flips status to readable_full via upload", async () => {
    const result = await runIntakeSourceCheckForUrl("https://mjm.mcgill.ca/article/view/764", {
      uploadedText: cadeskyBody,
      uploadedVia: "upload",
    });
    expect(result.entry.status).toBe("readable_full");
    expect(result.entry.via).toBe("upload");
    expect(result.needsPdf).toBe(false);
  });

  it("short student upload is still readable_full (no 6k bar)", async () => {
    const short = "A. Placeholder PDF extract with enough words to be non-empty student upload text.";
    const result = await runIntakeSourceCheckForUrl("https://example.com/broken", {
      uploadedText: short,
      uploadedVia: "upload",
    });
    expect(result.entry.status).toBe("readable_full");
    expect(result.entry.charCount).toBe(short.length);
    expect(result.needsPdf).toBe(false);
  });
});