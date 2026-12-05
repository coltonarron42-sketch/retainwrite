import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LeadBatchView } from "@/components/coaching/lead-batch";
import { exampleLeadBatch, leadTierLabel } from "@/lib/coaching/exampleLeads";
import { leadTrigger } from "@/lib/coaching/leadOffer";
import type { PreparedLead } from "@/lib/coaching/leadBatch";

const summary = (title: string) => [`${title} is a real page with a short summary a student can open and check.`];

function material(title: string, url: string | null, fromStudent = false) {
  return { title, points: summary(title), url, fromStudent };
}

describe("research leads stay on demand and fill by source tier", () => {
  it("does not search on a usable idea", () => {
    const idea = "The WPA put millions of people to work on public projects.";
    expect(leadTrigger({ kind: "body", text: idea, offerShown: false, warmUpThisTurn: false })).toBe("none");
    expect(leadTrigger({ kind: "body", text: "idk", offerShown: false, warmUpThisTurn: false })).toBe("offer");
    expect(leadTrigger({ kind: "body", text: "Can you show me some research leads?", offerShown: true, warmUpThisTurn: false })).toBe("batch");
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const search = loop.slice(loop.indexOf("const wantsSources"), loop.indexOf("const draftMetrics"));
    expect(search).toContain('section?.loopStep === "search"');
    expect(search.indexOf('section?.loopStep === "search"')).toBeLessThan(search.indexOf("exampleLeadBatch"));
  });

  it("uses a lower tier only when the tier above cannot fill three safe leads", () => {
    const many = exampleLeadBatch({
      concept: "the New Deal",
      assignmentText: "Explain how the New Deal expanded federal power.",
      studentIdea: "Programs like the WPA changed who the government helped.",
      rubricRef: "body",
      section: { key: "body", title: "Body" },
      materials: [
        material("Upload A", null, true),
        material("Upload B", null, true),
        material("Upload C", null, true),
        material("Upload D", null, true),
        material("Journal of the New Deal", "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9/", false),
        material("News recap", "https://www.reuters.com/world/new-deal", false),
      ],
    });
    expect(many.candidates).toHaveLength(3);
    expect(many.candidates.every((lead) => lead.sourcePlace === "student")).toBe(true);
    expect(many.candidates.map((lead) => lead.name)).toEqual(["Upload A", "Upload B", "Upload C"]);

    const short = exampleLeadBatch({
      concept: "the New Deal",
      assignmentText: "Explain how the New Deal expanded federal power.",
      studentIdea: "Programs like the WPA changed who the government helped.",
      rubricRef: "body",
      section: { key: "body", title: "Body" },
      materials: [
        material("Upload A", null, true),
        material("Upload B", null, true),
        material("Journal one", "https://doi.org/10.1000/one", false),
        material("Journal two", "https://arxiv.org/abs/2401.00001", false),
        material("News recap", "https://www.reuters.com/world/new-deal", false),
      ],
    });
    expect(short.candidates.map((lead) => lead.sourcePlace)).toEqual(["student", "student", "scholarly"]);
    expect(short.candidates.some((lead) => lead.name === "News recap")).toBe(false);
  });

  it("does not invent a citation when no real page is stored", () => {
    const empty = exampleLeadBatch({
      concept: "the New Deal",
      assignmentText: "Explain the policy.",
      studentIdea: "My sentence about federal power.",
      rubricRef: "body",
      section: { key: "body", title: "Body" },
      materials: [
        { title: "A source your field usually cites", points: ["This is not a real page and has no address a student can open."], url: null },
      ],
    });
    expect(empty.candidates).toEqual([]);
    expect(empty.wildcard).toBeNull();
  });

  it("shows the source tier on the lead card", () => {
    const lead = {
      name: "Student upload: Bukele speech notes",
      rubricMatch: 1,
      rubricRef: "body",
      lessonLink: "From your materials",
      whyFits: "From your materials. Notes from the speech.",
      rank: 1,
      isWildcard: false,
      origin: "ai_suggested" as const,
      preselected: false as const,
      status: "to_verify" as const,
      sourcePlace: "student" as const,
    } satisfies PreparedLead;
    const html = renderToStaticMarkup(
      createElement(LeadBatchView, {
        ranked: [lead],
        wildcard: null,
        capReached: false,
        searchPrompt: null,
        onPick: () => undefined,
      }),
    );
    expect(html).toContain('data-lead-tier="student"');
    expect(html).toContain(leadTierLabel("student"));
    expect(leadTierLabel("scholarly")).toBe("Scholarly");
    expect(leadTierLabel("web")).toBe("Open web");
  });
});
