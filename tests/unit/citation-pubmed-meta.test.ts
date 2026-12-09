import { describe, expect, it, vi } from "vitest";
import { citeHintFromPageMeta } from "@/lib/flow-checks/citation-article-search";
import {
  fetchPubMedCitationMeta,
  normalizePubMedEsSummaryAuthor,
  parsePubMedEsSummaryJson,
  pubmedIdFromCitationUrl,
} from "@/lib/flow-checks/citation-pubmed-meta";

describe("citation pubmed esummary", () => {
  it("reads pmid from PubMed URLs", () => {
    expect(pubmedIdFromCitationUrl("https://pubmed.ncbi.nlm.nih.gov/11387859/")).toBe("11387859");
  });

  it("parses title, first author, and year from esummary JSON", () => {
    const meta = parsePubMedEsSummaryJson("11387859", {
      result: {
        uids: ["11387859"],
        "11387859": {
          title: "The ethical use of placebo controls in clinical research",
          authors: [
            { name: "La Vaque TJ", authtype: "Author" },
            { name: "Rossiter T", authtype: "Author" },
          ],
          pubdate: "2001 May",
        },
      },
    });
    expect(meta?.title).toMatch(/placebo controls/i);
    expect(meta?.authors[0]).toMatch(/La Vaque,/i);
    expect(meta?.year).toBe("2001");
  });

  it("fetches esummary with mocked fetch", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          result: {
            uids: ["11387859"],
            "11387859": {
              title: "Placebo ethics in trials",
              authors: [{ name: "Smith J", authtype: "Author" }],
              pubdate: "2019",
            },
          },
        }),
        { status: 200 },
      ),
    ) as typeof fetch;
    const meta = await fetchPubMedCitationMeta("https://pubmed.ncbi.nlm.nih.gov/11387859/", {
      fetchImpl,
      timeoutMs: 2000,
    });
    expect(meta?.title).toBe("Placebo ethics in trials");
    expect(String(vi.mocked(fetchImpl).mock.calls[0]?.[0])).toContain("esummary.fcgi");
  });

  it("normalizes Surname Initials for APA and MLA cite hints", () => {
    expect(normalizePubMedEsSummaryAuthor("Jorge RE")).toBe("Jorge, RE");
    expect(normalizePubMedEsSummaryAuthor("Robinson RG")).toBe("Robinson, RG");
    const meta = parsePubMedEsSummaryJson("1", {
      result: {
        uids: ["1"],
        "1": {
          title: "Trial outcomes",
          authors: [
            { name: "Jorge RE", authtype: "Author" },
            { name: "Robinson RG", authtype: "Author" },
          ],
          pubdate: "2003",
        },
      },
    });
    expect(meta?.authors).toEqual(["Jorge, RE", "Robinson, RG"]);
    expect(citeHintFromPageMeta(meta!, "APA 7")).toBe("(Jorge & Robinson, 2003)");
    expect(citeHintFromPageMeta(meta!, "MLA 9")).toBe("(Jorge and Robinson)");
  });

  it("strips Jr before initials so APA uses Beasley et al., not CM", () => {
    expect(normalizePubMedEsSummaryAuthor("Beasley CM Jr")).toBe("Beasley, CM");
    const meta = parsePubMedEsSummaryJson("2", {
      result: {
        uids: ["2"],
        "2": {
          title: "Antidepressant trial safety",
          authors: [
            { name: "Beasley CM Jr", authtype: "Author" },
            { name: "Dornseif BE", authtype: "Author" },
            { name: "Bosomworth JC", authtype: "Author" },
          ],
          pubdate: "2007",
        },
      },
    });
    expect(meta?.authors[0]).toBe("Beasley, CM");
    expect(citeHintFromPageMeta(meta!, "APA 7")).toBe("(Beasley et al., 2007)");
  });
});