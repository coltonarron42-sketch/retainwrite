import { describe, expect, it } from "vitest";
import { projectSkeleton, ruleShape, type SkeletonView } from "@/lib/skeleton/shape";
import { needsTitlePage, paperSections, previewText, sectionHref, sectionTarget, skeletonWordsFromSession } from "@/lib/skeleton/sections";

const viewFor = (words: number): SkeletonView => projectSkeleton(ruleShape({ text: "Explain which leadership style works best.", words }), null);
const session = (over: Partial<Record<"intro" | "body" | "conclusion", { status?: string; ideas?: string[] }>> = {}) =>
  (["intro", "body", "conclusion"] as const).map((k) => ({ key: k, kind: k, status: over[k]?.status ?? "open", ideas: over[k]?.ideas ?? [] }));

describe("PC-30 Skeleton sections: order and count", () => {
  it("is Introduction, Body Paragraph 1..N, Conclusion, with N from the paper's length", () => {
    const short = paperSections({ view: viewFor(800), words: {} });
    expect(short.map((s) => s.kicker)).toEqual(["Introduction", "Body Paragraph 1", "Body Paragraph 2", "Conclusion"]);
    const long = paperSections({ view: viewFor(2000), words: {} });
    // QA (after #82): ~300 words a body after ~300 for the intro and conclusion: 2,000 words → 6.
    expect(long.filter((s) => s.group === "body")).toHaveLength(6);
    expect(long[0]!.kicker).toBe("Introduction");
    expect(long.at(-1)!.kicker).toBe("Conclusion");
    expect(long.filter((s) => s.group === "body").map((s) => s.kicker)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Body Paragraph ${n}`));
  });
  it("round 3: titles come from #64's shaped skeleton, not generic labels", () => {
    // Rules stand-in shape: the per-paragraph focus becomes the title.
    const rules = paperSections({ view: viewFor(1600), words: {} });
    expect(rules.map((s) => s.title)).toEqual(["Hook, context and your thesis", "Leadership example 1", "Leadership example 2", "Leadership example 3", "Tie it to the theory", "Bring it home and recap"]);
    // Model shape (ghost #1) focus, then ghost #2's short title wins when it's in.
    const v = viewFor(800);
    v.blocks[1]!.sub = "servant leadership in daily decisions";
    v.blocks[2]!.title = "Walton and the store visits";
    const rows = paperSections({ view: v, words: {} });
    expect(rows[1]).toMatchObject({ kicker: "Body Paragraph 1", title: "Servant leadership in daily decisions" });
    expect(rows[2]).toMatchObject({ kicker: "Body Paragraph 2", title: "Walton and the store visits" });
    expect(rows.filter((r) => r.group === "body").every((r) => !/^Body Paragraph \d+$/.test(r.title))).toBe(true);
  });
  it("puts a title page first only when the assignment asks for one", () => {
    expect(paperSections({ view: viewFor(800), words: {}, titlePage: true })[0]).toMatchObject({ id: "title", title: "Title Page", completed: false, sectionKey: null });
    expect(needsTitlePage({ formattingRules: ["Include a title page"] })).toBe(true);
    expect(needsTitlePage({ citationStyle: "apa" })).toBe(false);
    expect(needsTitlePage({ citationStyle: "mla" })).toBe(false);
    expect(needsTitlePage({ text: "No title page needed.", citationStyle: "apa" })).toBe(false);
    expect(needsTitlePage({})).toBe(false);
  });
  it("is empty while there's no shape yet (the building state shows instead)", () => {
    expect(paperSections({ view: null, words: {} })).toEqual([]);
  });
});

describe("PC-30 Skeleton sections: status and content", () => {
  it("a section is done only when locked AND it has the student's own words", () => {
    const words = skeletonWordsFromSession(
      session({ intro: { status: "confirmed", ideas: ["Walton put associates first."] }, body: { status: "open", ideas: ["n1", "n2"] }, conclusion: { status: "confirmed", ideas: [] } }),
    );
    const rows = paperSections({ view: viewFor(800), words });
    expect(rows.find((r) => r.group === "intro")).toMatchObject({ completed: true, preview: ["Walton put associates first."] });
    // Notes but not locked: title only.
    expect(rows.filter((r) => r.group === "body").every((r) => !r.completed && r.preview.length === 0)).toBe(true);
    // Locked but no words: title only.
    expect(rows.find((r) => r.group === "conclusion")).toMatchObject({ completed: false, preview: [] });
  });
  it("Stage 3 outlined sections count as done and body notes spread over the body paragraphs", () => {
    const words = skeletonWordsFromSession(session({ body: { ideas: ["first point", "second point", "third point"] } }), ["body"]);
    const body = paperSections({ view: viewFor(800), words }).filter((r) => r.group === "body");
    expect(body.map((b) => b.preview)).toEqual([["first point"], ["second point", "third point"]]);
    expect(body.every((b) => b.completed && b.sectionKey === "body")).toBe(true);
  });
  it("uses ghost #2's idea refs when no title names a picked style; a title is a heading only, never card words", () => {
    const v = viewFor(800);
    v.blocks[1]!.ideaRefs = [1];
    v.blocks[1]!.title = "Sam Walton, change story";
    const words = skeletonWordsFromSession(session({ body: { status: "confirmed", ideas: ["a", "b"] } }));
    const rows = paperSections({ view: v, words });
    expect(rows[1]).toMatchObject({ kicker: "Body Paragraph 1", title: "Sam Walton, change story", preview: ["b"] });
    expect(JSON.stringify(rows.map((r) => r.preview))).not.toContain("Sam Walton, change");
  });
  it("QA 13ccbcdb: with titles from their picked styles, notes go in order (the model's refs can't move them)", () => {
    const v = viewFor(800);
    v.blocks[1]!.ideaRefs = [1];
    v.blocks[1]!.title = "Sam Walton, servant leadership";
    const words = skeletonWordsFromSession(session({ body: { status: "confirmed", ideas: ["a", "b"] } }));
    const rows = paperSections({ view: v, words });
    expect(rows[1]).toMatchObject({ kicker: "Body Paragraph 1", title: "Sam Walton, servant leadership", preview: ["a"] });
    expect(JSON.stringify(rows.map((r) => r.preview))).not.toContain("Sam Walton, servant");
  });
  it("blank notes are dropped", () => {
    const words = skeletonWordsFromSession(session({ intro: { status: "confirmed", ideas: ["  ", ""] } }));
    expect(paperSections({ view: viewFor(800), words })[0]!.completed).toBe(false);
  });
  it("previews cut on a word, never mid-word", () => {
    const t = previewText(["word ".repeat(200)], 50);
    expect(t.endsWith("word…")).toBe(true);
    expect(t.length).toBeLessThanOrEqual(51);
  });
});

describe("PC-30 open a section: where it's worked on now", () => {
  const body = { sectionKey: "body" };
  it("nothing opens in Stage 1; Stage 2 opens Stance; later the Stage 3 outline", () => {
    expect(sectionTarget(1, body)).toBeNull();
    expect(sectionTarget(2, body)).toEqual({ stage: 2, section: "body" });
    expect(sectionTarget(3, body)).toEqual({ stage: 3, section: "body" });
    expect(sectionTarget(5, body)).toEqual({ stage: 3, section: "body" });
    expect(sectionTarget(3, { sectionKey: null })).toBeNull();
    expect(sectionHref("p1", { stage: 2, section: "body" })).toBe("/app/papers/p1/chat?section=body");
  });
});

describe("PC-30 a note shows in one card only", () => {
  it("two paragraphs pointing at the same note: the first one keeps it", () => {
    const v = viewFor(1600);
    const body = v.blocks.filter((b) => b.group === "body");
    body[0]!.ideaRefs = [0];
    body[3]!.ideaRefs = [0, 1];
    const words = skeletonWordsFromSession(session({ body: { status: "confirmed", ideas: ["listen to the team", "second"] } }));
    const rows = paperSections({ view: v, words }).filter((r) => r.group === "body");
    expect(rows[0]!.preview).toEqual(["listen to the team"]);
    expect(rows[3]!.preview).toEqual(["second"]);
  });
});

describe("PC-30 placed and unplaced notes", () => {
  it("a note ghost #2 placed in paragraph 4 is not also shown in paragraph 1", () => {
    const v = viewFor(1800);
    const body = v.blocks.filter((b) => b.group === "body");
    body[3]!.ideaRefs = [0];
    const words = skeletonWordsFromSession(session({ body: { status: "confirmed", ideas: ["listen to the team", "free note"] } }));
    const rows = paperSections({ view: v, words }).filter((r) => r.group === "body");
    expect(rows.map((r) => r.preview)).toEqual([["free note"], [], [], ["listen to the team"], []]);
  });
});
