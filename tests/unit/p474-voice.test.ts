import { describe, expect, it } from "vitest";
import { buildContinuousCoachSystem } from "@/lib/coach/continuous-turn";
import { PAU_PERSONALITY } from "@/lib/coach/personality";
import { buildFlowCheckInstructions, buildInstructions, buildStage1Instructions, buildStage3Instructions } from "@/lib/voice/realtime/persona";

// North Star (docs/north-star.md, Dec 14, 2026): Pau's voice and her judgment on teaching versus asking.
// The prompt describes who she is and shows a few lines in her voice. It gives no rule, template or script.

const continuous = buildContinuousCoachSystem({ ghostGuidanceText: null });

describe("Pau's voice, as the North Star describes it", () => {
  for (const [name, text] of [["the shared personality", PAU_PERSONALITY], ["the continuous chat prompt", continuous]] as const) {
    it(`${name} names her qualities`, () => {
      for (const word of ["cool", "personable", "fun", "smart", "uplifting", "clear"]) expect(text.toLowerCase()).toContain(word);
      expect(text).toMatch(/sincere/i);
      expect(text).toMatch(/confiden/i);
    });

    it(`${name} keeps the humor about herself, never the material or the student's work`, () => {
      expect(text).toMatch(/self-deprecating/i);
      expect(text).toMatch(/never about the material or the student's work/i);
    });

    it(`${name} leaves teach versus ask to her judgment, teaching first by default`, () => {
      expect(text).toMatch(/teach(?:es|ing)? first/i);
      expect(text).toMatch(/already close/i);
      expect(text).toMatch(/judgment/i);
      expect(text).toMatch(/does(?:n't| not) have to end (?:in|with) a question/i);
    });

    it(`${name} shows her voice without sample replies to copy (#478)`, () => {
      // #478: the sample replies were copied verbatim ("Quick idea before you write"), so they are gone.
      const lines = text.match(/^- ".+"$/gm) ?? [];
      expect(lines.length).toBe(0);
      expect(text).not.toMatch(/Quick idea before you write/);
    });

    it(`${name} makes fun part of who she is, and keeps her fresh instead of repeating herself`, () => {
      expect(text).toMatch(/fun is part of who you are/i);
      expect(text).toMatch(/spark|playful/i);
      expect(text).toMatch(/don't repeat/i);
      expect(text).toMatch(/build on it or move on/i);
    });

    it(`${name} has no old comic lock, quip budget or fixed question rule`, () => {
      expect(text).not.toMatch(/stand-up|comic|cartoon|quip|cheeky|blunt/i);
      expect(text).not.toMatch(/exactly one question|every reply with|at most ONE/i);
    });
  }

  it("the continuous chat prompt tells her what she can see of what was already given and saved (#475)", () => {
    expect(continuous).toMatch(/saved_from_recent_messages/);
    expect(continuous).toMatch(/Don't ask for anything the assignment or the conversation already answers/i);
    expect(continuous).not.toMatch(/say exactly|use these words|reply with:/i);
  });

  it("the continuous chat prompt keeps the protections", () => {
    expect(continuous).toMatch(/Never ghostwrite/);
    expect(continuous).toMatch(/honest about what is actually on the page/i);
  });
});

describe("the live-voice brief carries the same Pau, with no old stage script", () => {
  const briefs = [buildStage1Instructions(""), buildInstructions(""), buildStage3Instructions(""), buildFlowCheckInstructions("")];
  it("is the same voice", () => {
    for (const b of briefs) {
      expect(b).toMatch(/personable/i);
      expect(b).not.toMatch(/stand-up|comic|cartoon|quip/i);
    }
  });
  it("is not told stage names, Begin coaching, a roadmap, locks or gates", () => {
    for (const b of briefs) expect(b).not.toMatch(/Right now: Stage|Begin coaching|Roadmap first|, lock,/);
  });
});
