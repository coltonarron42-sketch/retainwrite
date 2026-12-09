import { describe, expect, it, vi } from "vitest";
import {
  articleWhyFromCrossrefMeta,
  doiFromUrl,
  fetchCrossrefMetadataForUrl,
  fetchCrossrefWorkByDoi,
} from "@/lib/flow-checks/citation-crossref";

describe("citation crossref", () => {
  it("parses DOI from doi.org and publisher paths", () => {
    expect(doiFromUrl("https://doi.org/10.1016/j.biopsy.2004.01.001")).toBe("10.1016/j.biopsy.2004.01.001");
    expect(doiFromUrl("https://www.sciencedirect.com/science/article/pii/S0006322304001234/doi/10.1016/j.biopsy.2004.01.001")).toBe(
      "10.1016/j.biopsy.2004.01.001",
    );
    expect(doiFromUrl("https://www.apa.org/monitor/ethics")).toBeNull();
  });

  it("maps Crossref work JSON to title, authors, year, and abstract", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          message: {
            title: ["Placebo controls and suicide rates in depression trials"],
            author: [{ family: "Cadesky", given: "Eric" }],
            published: { "date-parts": [[2001, 3, 1]] },
            abstract: "<jats:p>Fluoxetine and placebo groups showed no difference in suicide rates.</jats:p>",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as typeof fetch;
    const meta = await fetchCrossrefWorkByDoi("10.1234/example", { fetchImpl, timeoutMs: 2000 });
    expect(meta?.title).toMatch(/Placebo controls/i);
    expect(meta?.authors[0]).toMatch(/Cadesky/i);
    expect(meta?.year).toBe("2001");
    expect(meta?.abstract).toMatch(/fluoxetine/i);
    const mocked = vi.mocked(fetchImpl);
    expect(String(mocked.mock.calls[0]?.[0])).toContain("api.crossref.org");
    const headers = mocked.mock.calls[0]?.[1]?.headers as Record<string, string> | undefined;
    expect(headers?.["User-Agent"]).toMatch(/mailto:support@retainwrite.com/);
  });

  it("accepts Crossref search hits only when URL or DOI matches the pick", async () => {
    const pickUrl = "https://www.sciencedirect.com/science/article/pii/S0123456789";
    const fetchImpl = vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/works?query=")) {
        return new Response(
          JSON.stringify({
            message: {
              items: [
                {
                  title: ["Informed consent in psychiatric placebo trials"],
                  author: [{ family: "Smith", given: "A." }],
                  published: { "date-parts": [[2019]] },
                  URL: pickUrl,
                  DOI: "10.1016/j.example.2019.01.001",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    }) as typeof fetch;
    const meta = await fetchCrossrefMetadataForUrl(pickUrl, {
      fetchImpl,
      timeoutMs: 2000,
    });
    expect(meta?.title).toMatch(/Informed consent/i);
    expect(fetchImpl).toHaveBeenCalled();
  });

  it("returns null when Crossref search items do not match the pick URL", async () => {
    const { searchCrossrefByUrl } = await import("@/lib/flow-checks/citation-crossref");
    const pickUrl = "https://www.sciencedirect.com/science/article/pii/S0123456789";
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          message: {
            items: [
              {
                title: ["Unrelated meta-analysis"],
                author: [{ family: "Wrong", given: "Author" }],
                URL: "https://other.publisher.example/articles/abc",
                DOI: "10.5555/unrelated",
              },
            ],
          },
        }),
        { status: 200 },
      ),
    ) as typeof fetch;
    expect(await searchCrossrefByUrl(pickUrl, { fetchImpl, timeoutMs: 2000 })).toBeNull();
  });

  it("builds per-result why from abstract overlap with the claim", () => {
    const why = articleWhyFromCrossrefMeta(
      "One depression study found no difference in suicide rates between placebo and fluoxetine.",
      {
        title: "Trial ethics",
        authors: ["Cadesky, Eric"],
        year: "2001",
        abstract: "Rates of suicide did not differ between fluoxetine and placebo arms in a large depression trial.",
      },
    );
    expect(why.length).toBeGreaterThan(20);
    expect(why.toLowerCase()).toMatch(/suicide|fluoxetine|placebo/);
  });

  it("does not invent metadata when Crossref fails", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 500 })) as typeof fetch;
    const meta = await fetchCrossrefMetadataForUrl("https://publisher.example/paper/1", { fetchImpl, timeoutMs: 500 });
    expect(meta).toBeNull();
  });
});