import { describe, expect, it } from "vitest";
import {
  citeHintFromPageMeta,
  mergeArticlePicks,
} from "@/lib/flow-checks/citation-article-search";
import { parseCitationPageMetaFromHtml } from "@/lib/flow-checks/citation-page-meta";

const sampleHtml = `<!DOCTYPE html><html><head>
<meta name="citation_title" content="Guilty but Civilly Disobedient: Reconciling Civil Disobedience with the Rule of Law" />
<meta name="citation_author" content="Hall, Ronald E." />
<meta name="citation_publication_date" content="2007/01/01" />
<meta property="og:title" content="Guilty but Civilly Disobedient" />
<title>Guilty but Civilly Disobedient | Cardozo Law Review</title>
</head><body></body></html>`;

const placeboTitleHtml = `<!DOCTYPE html><html><head>
<meta name="citation_title" content="Are Placebo-Controlled Studies Ethical in Psychiatric Research?" />
<meta name="citation_author" content="Cadesky, Kevin" />
<meta name="citation_publication_date" content="2001/01/01" />
<title>Are Placebo-Controlled Studies Ethical in Psychiatric Research? | MJM</title>
</head><body></body></html>`;

const twoAuthorHtml = `<!DOCTYPE html><html><head>
<meta name="citation_author" content="Cadesky, Kevin" />
<meta name="citation_author" content="Weijer, Charles" />
<meta name="citation_publication_date" content="2001/01/01" />
</head><body></body></html>`;

const threeAuthorHtml = `<!DOCTYPE html><html><head>
<meta name="citation_author" content="Cadesky, Kevin" />
<meta name="citation_author" content="Weijer, Charles" />
<meta name="citation_author" content="Elliott, Carl" />
<meta name="citation_publication_date" content="2001/01/01" />
</head><body></body></html>`;

describe("citation page meta", () => {
  it("keeps hyphenated citation_title intact while trimming spaced site suffix on title tag", () => {
    const meta = parseCitationPageMetaFromHtml(placeboTitleHtml);
    expect(meta.title).toBe("Are Placebo-Controlled Studies Ethical in Psychiatric Research?");
    expect(meta.title).not.toBe("Are Placebo");
  });

  it("builds APA and MLA hints from all citation_author tags", () => {
    const two = parseCitationPageMetaFromHtml(twoAuthorHtml);
    expect(citeHintFromPageMeta(two, "APA 7")).toBe("(Cadesky & Weijer, 2001)");
    expect(citeHintFromPageMeta(two, "MLA 9")).toBe("(Cadesky and Weijer)");
    const three = parseCitationPageMetaFromHtml(threeAuthorHtml);
    expect(citeHintFromPageMeta(three, "APA 7")).toBe("(Cadesky et al., 2001)");
    expect(citeHintFromPageMeta(three, "MLA 9")).toBe("(Cadesky et al.)");
  });

  it("reads citation_title, author, and year from page head", () => {
    const meta = parseCitationPageMetaFromHtml(sampleHtml);
    expect(meta.title).toMatch(/Guilty but Civilly Disobedient/i);
    expect(meta.authors[0]).toMatch(/Hall/i);
    expect(meta.year).toBe("2007");
    expect(citeHintFromPageMeta(meta, "MLA 9")).toMatch(/Hall/);
    expect(citeHintFromPageMeta(meta, "APA 7")).toMatch(/2007/);
  });

  it("keeps per-url reasons and omits generic fallback text", () => {
    const picks = mergeArticlePicks({
      sources: [
        { title: "https://open.mitchellhamline.edu/facsch/436", url: "https://open.mitchellhamline.edu/facsch/436" },
        { title: "https://cardozo.yu.edu/lawreview", url: "https://cardozo.yu.edu/lawreview" },
      ],
      whyRows: [
        {
          url: "https://open.mitchellhamline.edu/facsch/436",
          why: "Failinger ties conscience and civil disobedience to protest ethics.",
        },
        {
          url: "https://cardozo.yu.edu/lawreview",
          why: "Hall discusses civil disobedience under the rule of law.",
        },
      ],
      citationStyle: "MLA 9",
    });
    expect(picks).toHaveLength(2);
    expect(picks[0]!.why).not.toBe(picks[1]!.why);
    expect(picks[0]!.why).toMatch(/Failinger/);
    expect(picks[1]!.why).toMatch(/Hall/);
    expect(picks[0]!.why).not.toMatch(/came up in a scholarly search/i);
  });
});