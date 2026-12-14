import { describe, expect, it } from "vitest";
import {
  announcedSectionFor,
  flowCheckAsk,
  recentConversationForPrompt,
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




function writtenDoc(skip: string[] = []): SharedPaperDocument {
  const d = doc();
  for (const sec of d.sections) {
    if (skip.includes(sec.id)) continue;
    (sec.sentences as unknown[]).push({ id: `${sec.id}-s`, text: "A real sentence in the student's words.", order: 0, sourceIdeaIds: [], updatedAt: AT, updatedBy: "student" });
  }
  return d;
}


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

