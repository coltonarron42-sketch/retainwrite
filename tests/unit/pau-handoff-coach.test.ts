import { describe, expect, it } from "vitest";
import { skeletonPauHandoffCoachFocus, skeletonPauHandoffCoachRequest } from "@/lib/skeleton/pau-handoff-coach";

const HANDOFF = {
  paperId: "p1",
  sectionKey: "body",
  sectionTitle: "Story hour",
  sentenceIndex: 1,
  sentenceText: "The library hosts weekly story hour for children.",
  sectionProse: "Intro line. The library hosts weekly story hour for children. Closing line.",
  composerSeed: "",
};

describe("skeletonPauHandoffCoach", () => {
  it("includes focus sentence and neighbors", () => {
    const focus = skeletonPauHandoffCoachFocus(HANDOFF);
    expect(focus).toContain('Focus sentence (2): "The library hosts weekly story hour for children."');
    expect(focus).toContain('Sentence before: "Intro line."');
    expect(focus).toContain('Sentence after: "Closing line."');
    expect(focus).toContain("Section: Story hour");
  });

  it("requests coach on the sentence only", () => {
    const req = skeletonPauHandoffCoachRequest(HANDOFF, "How can I say this more clearly?");
    expect(req.notes).toContain("Focus sentence");
    expect(req.ask).toMatch(/whole paper/i);
    expect(req.section).toBe("Story hour");
    expect(req.message).toBe("How can I say this more clearly?");
    expect(req.focus.sentence).toBe("The library hosts weekly story hour for children.");
    expect(req.focus.before).toBe("Intro line.");
    expect(req.focus.after).toBe("Closing line.");
    expect(req.focus.sectionTitle).toBe("Story hour");
  });
});