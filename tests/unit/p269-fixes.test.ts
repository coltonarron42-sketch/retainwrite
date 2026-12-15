import { describe, expect, it } from "vitest";
import { createEmptySharedDocument, parseSharedDocument } from "@/lib/papers/shared-document";
import { buildInitialOutlineFromAssignment, isWholePaperLabel } from "@/lib/skeleton/intake-outline";
import { parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import { replyInputFor } from "@/lib/coach/continuous-input";

const mk = (id: string, title: string, role: string, order: number, texts: string[] = []) => ({
  id, title, role, order, status: "open", prose: texts.join(" "),
  sentences: texts.map((text, i) => ({ id: `${id}-${i}`, text, order: i, sourceIdeaIds: [] })),
  notes: [], sectionVersion: 1, lastStudentEditAt: null, updatedAt: "", updatedBy: "student",
});
function doc(extra: object[] = []) {
  const d = createEmptySharedDocument("p", { title: "Cars" });
  return { ...d, sections: [...extra, mk("intro", "Intro with a thesis", "intro", 1), mk("body", "three body paragraphs", "body", 2), mk("conclusion", "conclusion", "conclusion", 3)] } as typeof d;
}

describe("#494: the assignment format does not become a Skeleton section", () => {
  it("recognises whole-paper labels", () => {
    expect(isWholePaperLabel("5-paragraph argumentative essay")).toBe(true);
    expect(isWholePaperLabel("three body paragraphs")).toBe(false);
  });
  it("leaves it out of a new outline", () => {
    const out = buildInitialOutlineFromAssignment({
      requirements: { structuralRequirements: { value: ["5-paragraph argumentative essay", "Introduction with a thesis", "Three body paragraphs", "Conclusion"] } } as never,
      rawText: "",
    });
    expect(out.map((s) => s.title)).toEqual(["Introduction with a thesis", "Three body paragraphs", "Conclusion"]);
  });
  it("drops an empty stray section on existing papers and moves its writing into the introduction", () => {
    const empty = parseSharedDocument(JSON.stringify(doc([mk("stray", "5-paragraph argumentative essay", "other", 0)])));
    expect(empty?.sections.map((s) => s.id)).toEqual(["intro", "body", "conclusion"]);
    const filled = parseSharedDocument(
      JSON.stringify(doc([mk("stray", "5-paragraph argumentative essay", "other", 0, ["This essay explains why weekend car bans would help downtown."])])),
    );
    expect(filled?.sections.map((s) => s.id)).toEqual(["intro", "body", "conclusion"]);
    expect(filled?.sections[0]?.sentences.map((s) => s.text)).toContain("This essay explains why weekend car bans would help downtown.");
  });
});

describe("#489: hedged ideas stay notes, and a sentence sent with 'keep these as sentences' is saved", () => {
  it("keeps 'maybe something about traffic?' as a note even when the bookkeeping skipped it", () => {
    const p = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: "maybe something about traffic?",
      payload: parseContinuousTurnOutput({ paragraphIntent: "none", targetSectionId: "body" }),
    });
    const notes = p.pauOps.flatMap((o) => (o.type === "set_section_notes" ? (o as unknown as { notes: { text: string }[] }).notes.map((n) => n.text) : []));
    expect(notes).toContain("maybe something about traffic?");
  });
  it("places the conclusion sentence from the same message as the keep request", () => {
    const text = "For my conclusion, weekend car bans make downtown a place for people, not just cars.";
    const p = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: `${text} keep these as sentences`,
      payload: parseContinuousTurnOutput({ paragraphIntent: "paper_sentence", targetSectionId: "conclusion", studentTextToPlace: text }),
      earlierStudentMessages: [],
    });
    expect(p.studentOps).toEqual([expect.objectContaining({ type: "insert_sentence", sectionId: "conclusion", text })]);
  });
});

describe("#478: Pau's previous reply is not sent to her twice", () => {
  it("leaves coach_asked empty when it repeats her last turn in the conversation", () => {
    const last = "Got it—traffic is a fresh angle. Which would you like to try?";
    const input = replyInputFor({
      section: "conclusion",
      ask: last,
      message: "keep these as sentences",
      block: "",
      skeleton: null,
      progress: null,
      turns: [
        { who: "student", text: "traffic" },
        { who: "pau", text: last },
      ],
    });
    expect(input.coach_asked).toBe("");
  });
});
