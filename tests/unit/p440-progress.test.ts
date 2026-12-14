import { describe, expect, it } from "vitest";
import {
  announcedSectionFor,
  flowCheckAsk,
  recentConversationForPrompt,
  shapeContinuousReply,
} from "@/lib/coach/continuous-progress";
import { activeSectionFor } from "@/lib/papers/active-section";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Real Pau replies and student lines from QA paper 248e56b1 (read-only copy).
const AT = "2026-12-14T04:45:00.000Z";
const SECTIONS: [string, string][] = [
  ["intro", "introduction paragraph leading into topic and context"],
  ["summary-paragraph-of-professiona", "summary paragraph of professional text"],
  ["intro-2", "thesis statement presenting an arguable claim about effectiveness of methods"],
  ["body", "analysis section (body) of at least two to three full pages"],
  ["conclusion", "conclusion restating thesis and tying together claims"],
];
const INTRO = SECTIONS[0]![1];
const SUMMARY = SECTIONS[1]![1];

function doc(): SharedPaperDocument {
  return {
    v: 1,
    paperId: "248e56b1",
    version: 3,
    title: null,
    titleUpdatedBy: null,
    updatedAt: AT,
    updatedBy: "pau",
    sections: SECTIONS.map(([id, title], order) => ({
      id,
      title,
      role: "other",
      order,
      status: "open",
      prose: "",
      sentences: [],
      notes: [],
      sectionVersion: 1,
      lastStudentEditAt: null,
      updatedAt: AT,
      updatedBy: "pau",
    })),
  } as unknown as SharedPaperDocument;
}

type T = { who: "student" | "pau"; text: string; sectionKey?: string | null };
const s = (text: string, sectionKey: string): T => ({ who: "student", text, sectionKey });
const p = (text: string, sectionKey: string): T => ({ who: "pau", text, sectionKey });

const R19 = "That sentence covers the opening claim. Now add Kozol's full name, the exact essay title, and a couple of the big claims he makes (stats, conditions, tone).";
const R21 = "That adds a useful layer. Keep going and layer in the full name, the exact title, the stats or conditions he found, and the tone he uses.";
const R25 = "That sentence gets the main claim and the visits, but the summary paragraph still needs Kozol’s full name, the exact essay title, a few specific details (stats or conditions), and the tone you already spotted. Those four pieces together make the summary do its job.";
const R27 = "That’s the tone nailed down. Now the summary paragraph just needs his full name, the exact essay title, and one or two concrete details—like a stat or condition he saw—so readers know exactly what he’s writing about.";

const lastParaHasQuestion = (paras: string[]) => /\?\s*$/.test(paras.at(-1) ?? "");

describe("P2 #440: every reply ends with one question", () => {
  const replies = [
    ["intro reaction", "Got it—you're zooming in on the personal stories Kozol tells about kids in underfunded schools. That lines up with the intro's job of giving context and leading into the topic."],
    ["short praise", "Your point lands cleanly—Kozol's stories make the unfairness feel real instead of abstract."],
    ["title", "That title grabs the focus right on the feelings Kozol pulls out. You can tweak it later if something else fits better."],
  ] as const;
  for (const [name, text] of replies) {
    it(`adds a closing question: ${name}`, () => {
      const out = shapeContinuousReply({
        paras: [text],
        message: "My main point is that Kozol's emotional stories make readers feel how unfair segregation still is.",
        doc: doc(),
        turns: [],
        sectionHint: INTRO,
      });
      expect(lastParaHasQuestion(out)).toBe(true);
      expect((out.join(" ").match(/\?/g) ?? []).length).toBe(1);
    });
  }

  it("leaves a reply that already asks one question alone", () => {
    const paras = ["Nice detail.", "Which story from the essay stuck with you most?"];
    expect(shapeContinuousReply({ paras, message: "He opens with a visit to a school in the Bronx.", doc: doc(), turns: [], sectionHint: INTRO })).toEqual(paras);
  });
});

describe("P2 #440: the same checklist is not repeated", () => {
  const turns: T[] = [
    s("In \"Still Separate, Still Unequal,\" Jonathan Kozol argues that American schools have become segregated again.", SUMMARY),
    p(R19, SUMMARY),
    s("He backs this up with visits to schools and talks with students and teachers.", SUMMARY),
    p(R21, SUMMARY),
  ];
  it("replaces the third pass of the checklist with a move-on question", () => {
    const out = shapeContinuousReply({
      paras: [R25],
      message: "In \"Still Separate, Still Unequal,\" author Jonathan Kozol argues American schools are segregated again.",
      doc: doc(),
      turns,
      sectionHint: SUMMARY,
    });
    const text = out.join(" ");
    expect(text).not.toMatch(/full name/i);
    expect(lastParaHasQuestion(out)).toBe(true);
  });
  it("replaces the fourth pass too, with something different from the third", () => {
    const first = shapeContinuousReply({ paras: [R25], message: "His tone is frustrated and sad because so little has changed since Brown.", doc: doc(), turns, sectionHint: SUMMARY });
    const second = shapeContinuousReply({
      paras: [R27],
      message: "His tone is frustrated and sad because so little has changed since Brown.",
      doc: doc(),
      turns: [...turns, s("x", SUMMARY), p(first.join(" "), SUMMARY)],
      sectionHint: SUMMARY,
    });
    expect(second.join(" ")).not.toMatch(/full name/i);
    expect(second.join(" ")).not.toBe(first.join(" "));
  });
  it("keeps a fresh point that only shares a word or two", () => {
    const paras = ["Tone matters here. Which word would you pick for how Kozol sounds?"];
    expect(shapeContinuousReply({ paras, message: "The tone is angry about how little changed.", doc: doc(), turns, sectionHint: SUMMARY })).toEqual(paras);
  });
});

describe("P2 #440: finished sections stay finished", () => {
  const turns: T[] = [
    s("I'm done with the intro, what's next?", INTRO),
    p("Next up is the summary paragraph of Kozol's essay. Which claim does he make first?", SUMMARY),
    s("That's my summary done, what's next?", SUMMARY),
    p("• If the summary paragraph feels done, we can shift to the thesis next.\n• Want to sketch a first try at it?", SUMMARY),
  ];
  it("after 'Thesis is done' Pau points to the analysis, not back to the summary", () => {
    const out = shapeContinuousReply({
      paras: ["Summary paragraph next. It needs his full name, the essay title, and one or two concrete details so readers know exactly what he’s writing about."],
      message: "Thesis is done, what's next?",
      doc: writtenDoc(),
      turns,
      sectionHint: SUMMARY,
    });
    const text = out.join(" ");
    expect(text).toMatch(/analysis/i);
    expect(text).not.toMatch(/summary/i);
    expect(lastParaHasQuestion(out)).toBe(true);
  });
  it("keeps a model reply that already moves to the right section", () => {
    const paras = ["Great, the thesis is set. Next is the analysis: which example from Kozol will you start with?"];
    expect(shapeContinuousReply({ paras, message: "Thesis is done, what's next?", doc: writtenDoc(), turns, sectionHint: SUMMARY })).toEqual(paras);
  });
});

function writtenDoc(skip: string[] = []): SharedPaperDocument {
  const d = doc();
  for (const sec of d.sections) {
    if (skip.includes(sec.id)) continue;
    (sec.sentences as unknown[]).push({ id: `${sec.id}-s`, text: "A real sentence in the student's words.", order: 0, sourceIdeaIds: [], updatedAt: AT, updatedBy: "student" });
  }
  return d;
}

describe("P2 #440: Flow Check handoff (offered only when every section has the student's writing)", () => {
  const all: T[] = [];
  for (const [i, [, title]] of SECTIONS.entries()) {
    all.push(s(`${title.split(" ")[0]} is done, what's next?`, title));
    all.push(p(`Okay, moving on number ${i}. What do you want to say about it?`, title));
  }
  const CONCLUSION = SECTIONS[4]![1];
  it("offers Flow Check when the last section is marked done and every section has writing", () => {
    const out = shapeContinuousReply({
      paras: ["Conclusion is in good shape."],
      message: "Conclusion is done, what's next?",
      doc: writtenDoc(),
      turns: all.slice(0, -2),
      sectionHint: CONCLUSION,
    });
    expect(out.join(" ")).toMatch(/Flow Check/);
    expect(lastParaHasQuestion(out)).toBe(true);
  });
  it("does not offer it while a section has none of the student's writing; names that section instead", () => {
    const out = shapeContinuousReply({
      paras: ["Conclusion is in good shape."],
      message: "Conclusion is done, what's next?",
      doc: writtenDoc(["body"]),
      turns: all.slice(0, -2),
      sectionHint: CONCLUSION,
    });
    expect(out.join(" ")).not.toMatch(/Flow Check/);
    expect(out.join(" ")).toMatch(/analysis/i);
    expect(lastParaHasQuestion(out)).toBe(true);
  });
  it("does not offer it early on a long thread with three sections done (QA: offered at turn 2)", () => {
    const filler: T[] = [];
    for (let i = 0; i < 14; i += 1) filler.push(s(`Another detail number ${i} about how Kozol tells the stories.`, SUMMARY), p(`Noted ${i}. What next?`, SUMMARY));
    const out = shapeContinuousReply({
      paras: ["Nice detail. Which story is next?"],
      message: "He also describes a school with no working heat in winter.",
      doc: writtenDoc(),
      turns: [s("I'm done with the intro, what's next?", INTRO), p("ok. What next?", SUMMARY), s("That's my summary done, what's next?", SUMMARY), p("ok. What next?", SUMMARY), s("Thesis is done, what's next?", SUMMARY), p("ok. What next?", SUMMARY), ...filler],
      sectionHint: SUMMARY,
    });
    expect(out.join(" ")).not.toMatch(/Flow Check/);
  });
  it("does not offer it twice in a row", () => {
    const out = shapeContinuousReply({
      paras: ["Conclusion is in good shape."],
      message: "Conclusion is done, what's next?",
      doc: writtenDoc(),
      turns: [...all, p("Want to run a Flow Check now, or keep going?", SUMMARY)],
      sectionHint: CONCLUSION,
    });
    expect(out.join(" ")).not.toMatch(/Flow Check/);
  });
});

describe("P2 #440: typing 'let's do Flow Check' always starts it", () => {
  it.each(["Let's do Flow Check", "can we run flow check now?", "I'm ready for Flow Check"])("%s", (message) => {
    const r = flowCheckAsk({ message, doc: writtenDoc(["body"]) });
    expect(r?.ready).toBe(true);
    expect(r?.paras.join(" ")).toMatch(/Flow Check/);
    expect(r?.paras.join(" ")).toMatch(/analysis/i);
  });
  it("says it plainly when everything has writing", () => {
    const r = flowCheckAsk({ message: "let's do flow check", doc: writtenDoc() });
    expect(r?.ready).toBe(true);
    expect(r?.paras.join(" ")).not.toMatch(/none of your writing/i);
  });
  it("ignores unrelated messages", () => {
    expect(flowCheckAsk({ message: "The flow of my intro feels off to me.", doc: writtenDoc() })).toBeNull();
  });
});

describe("P2 #442: a reply's question matches the section the reply names", () => {
  it("'Next up is the analysis section' gets an analysis question, not a summary one (QA turns 3 and 5)", () => {
    const paras = ["Got it. Next up is the analysis section, where you show how Kozol's methods actually work on readers."];
    const out = shapeContinuousReply({
      paras,
      message: "Next section please.",
      doc: writtenDoc(["body"]),
      turns: [s("x", SUMMARY), p("ok. Which tone did he use?", SUMMARY)],
      sectionHint: SUMMARY,
    });
    expect(out.at(-1)).toMatch(/analysis/);
    expect(out.at(-1)).not.toMatch(/summary/);
    expect(announcedSectionFor(paras, writtenDoc())?.id).toBe("body");
  });
});

describe("P2 #442: Pau sees the real conversation", () => {
  it("keeps the last 16 turns and up to 700 characters of each", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ who: i % 2 ? ("pau" as const) : ("student" as const), text: `turn ${i} ` + "x".repeat(i === 25 ? 650 : 20) }));
    const out = recentConversationForPrompt(many);
    expect(out).toHaveLength(16);
    expect(out[0]!.text.startsWith("turn 14")).toBe(true);
    expect(out.filter((t) => t.text.startsWith("turn 25"))[0]!.text.length).toBeGreaterThan(600);
  });
});

describe("P2 #442: one section is the single source of truth for Pau, the save and the page", () => {
  it("Pau's announced section beats the page's section; with neither, the first section with no writing wins", () => {
    const d = writtenDoc(["body"]);
    expect(activeSectionFor({ doc: d, pauSectionId: "body", urlSectionId: "intro" })?.id).toBe("body");
    expect(activeSectionFor({ doc: d, pauSectionId: null, urlSectionId: "intro" })?.id).toBe("intro");
    expect(activeSectionFor({ doc: d, pauSectionId: null, urlSectionId: null })?.id).toBe("body");
  });
});

describe("P2 #440: no echo of the student's own sentence", () => {
  it("a reply that is just the student's sentence is replaced with a question", () => {
    const line = "Kozol steps into that gap and shows that segregation is still there today.";
    const out = shapeContinuousReply({ paras: [line], message: line, doc: doc(), turns: [], sectionHint: INTRO });
    expect(out.join(" ")).not.toBe(line);
    expect(lastParaHasQuestion(out)).toBe(true);
  });
});
