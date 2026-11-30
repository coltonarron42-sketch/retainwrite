import { describe, expect, it } from "vitest";
import { exampleLeadBatch } from "@/lib/coaching/exampleLeads";
import { citeUrl, passes, sourcePlace, sourcePlaceRank, sourceTier } from "@/lib/coach/source-quality";

describe("t302u source order", () => {
  it("puts a student upload ahead of a journal, and a journal ahead of news", () => {
    const batch = exampleLeadBatch({
      concept: "Bukele and public security",
      assignmentText: "Explain Bukele's security policy with sources.",
      studentIdea: "The crackdown changed daily life in San Salvador.",
      rubricRef: "body",
      section: { key: "body", title: "Body" },
      materials: [
        {
          title: "Reuters on El Salvador",
          points: ["A news report on arrests during the security campaign, with named officials and dates."],
          url: "https://www.reuters.com/world/americas/example",
        },
        {
          title: "Student upload: Bukele speech notes",
          points: ["The student's uploaded notes summarize a speech about the territorial control plan and the prisons."],
          fromStudent: true,
        },
        {
          title: "PMC review of mano dura",
          points: ["A journal review of mano dura policing in Central America, with a methods section and citations."],
          url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC0000001/",
        },
      ],
    });
    expect(batch.candidates.map((lead) => lead.name)).toEqual([
      "Student upload: Bukele speech notes",
      "PMC review of mano dura",
      "Reuters on El Salvador",
    ]);
    expect(batch.candidates[0]!.whyFits).toMatch(/From your materials/);
    expect(batch.candidates[0]!.whyFits).not.toMatch(/https?:\/\//);
    expect(batch.candidates[1]!.whyFits).toMatch(/ncbi\.nlm\.nih\.gov/);
    expect(batch.candidates.every((lead) => !/\?\s*$/.test(lead.name))).toBe(true);
  });

  it("does not invent a source card when nothing real is stored", () => {
    const batch = exampleLeadBatch({
      concept: "Bukele and public security",
      assignmentText: "Explain the policy.",
      studentIdea: "My sentence about the crackdown.",
      rubricRef: "body",
      section: { key: "body", title: "Body" },
    });
    expect(batch.candidates).toEqual([]);
    expect(batch.wildcard).toBeNull();
  });

  it("keeps scholarly hosts and drops aggregator homes", () => {
    for (const url of [
      "https://arxiv.org/abs/2401.00001",
      "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC1/",
      "https://eric.ed.gov/?id=ED123",
      "https://doaj.org/article/abc",
      "https://doi.org/10.1000/xyz",
    ]) {
      expect(passes(url), url).toBe(true);
      expect(sourcePlace(url)).toBe("scholarly");
    }
    expect(sourceTier("https://www.reuters.com/world/x")).toBe(2);
    expect(sourcePlace("https://www.reuters.com/world/x")).toBe("web");
    expect(sourcePlaceRank("scholarly")).toBeGreaterThan(sourcePlaceRank("web"));
    expect(sourcePlaceRank("student")).toBeGreaterThan(sourcePlaceRank("scholarly"));
    expect(passes("https://www.semanticscholar.org/paper/abc")).toBe(false);
    expect(passes("https://www.researchgate.net/publication/1")).toBe(false);
    expect(passes("https://papers.ssrn.com/sol3/papers.cfm?abstract_id=1")).toBe(true);
    expect(citeUrl("https://www.semanticscholar.org/paper/10.1000/xyz")).toBe("https://doi.org/10.1000/xyz");
    expect(citeUrl("https://scholar.google.com/scholar?q=sleep")).toBeNull();
    expect(sourceTier("https://hbr.org/2017/servant")).toBe(2);
    expect(sourceTier("https://journals.sagepub.com/doi/10.1177/x")).toBeGreaterThan(sourceTier("https://hbr.org/2017/servant"));
  });
});
