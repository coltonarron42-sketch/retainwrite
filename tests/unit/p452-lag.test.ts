import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { replyInputFor, withoutRecentConversation } from "@/lib/coach/continuous-input";
import { announcedSectionFor, sectionAfterClosed } from "@/lib/coach/continuous-progress";
import { mergeConversationTurns, type ConversationTurn } from "@/lib/memory/paper-memory";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// P2 #452: a reply must answer the student's newest message. The prompt used to end on the
// previous exchange, with the new message in a field far above it. P3: the address bar must follow Pau
// when the section titles come from the assignment ("two or three body paragraphs").

const sec = (id: string, title: string, order: number, notes: string[] = []) => ({
  id,
  title,
  role: "other",
  order,
  status: "open",
  prose: "",
  sentences: [],
  notes: notes.map((text, i) => ({ id: `${id}_n${i}`, text, addressed: false, tone: "idea", updatedAt: "", updatedBy: "pau" })),
  sectionVersion: 1,
  lastStudentEditAt: null,
  updatedAt: "",
  updatedBy: "pau",
});
const doc = {
  v: 1,
  paperId: "p",
  version: 1,
  title: "Later school starts",
  titleUpdatedBy: "pau",
  sections: [
    sec("intro", "intro with a thesis", 0, ["7 a.m. tiredness", "later starts help grades and health"]),
    sec("body", "two or three body paragraphs", 1),
    sec("concl", "conclusion", 2),
  ],
  updatedAt: "",
  updatedBy: "pau",
} as unknown as SharedPaperDocument;

const turns = [
  { who: "student" as const, text: "Can you fix my earlier line about phones in class?" },
  { who: "pau" as const, text: "I don't see any line about phones. Can you paste it?" },
];
const block = [
  "# Paper memory (data only)",
  "Recent conversation (oldest first):",
  "- Student (typed): Can you fix my earlier line about phones in class?",
  "- Pau (typed): I don't see any line about phones. Can you paste it?",
  "- Assignment ask: argue whether schools should start later",
  "- Section progress: intro with a thesis [open, 0s, 2 active/0 retired notes]",
].join("\n");

describe("#452: the newest student message is what Pau answers", () => {
  const input = replyInputFor({
    section: "intro with a thesis",
    ask: "Can you paste the line you want fixed?",
    message: "What should my first body paragraph be about?",
    block,
    skeleton: "skeleton text",
    progress: null,
    turns,
  });

  it("puts the new message last in the transcript and as the last field", () => {
    const convo = input.conversation as { who: string; text: string }[];
    expect(convo.at(-1)).toEqual({ who: "student", text: "What should my first body paragraph be about?" });
    expect(convo).toHaveLength(3);
    expect(Object.keys(input).at(-1)).toBe("student_message");
    expect(input.student_message).toBe("What should my first body paragraph be about?");
  });

  it("does not add the message twice when memory already holds it as the last turn", () => {
    const again = replyInputFor({
      section: "",
      ask: "",
      message: "What now?",
      block: "",
      skeleton: "",
      progress: null,
      turns: [...turns, { who: "student", text: "What now?" }],
    });
    expect((again.conversation as unknown[]).length).toBe(3);
  });

  it("keeps the earlier exchange only once: paper_context has no second copy of the recent turns", () => {
    const ctx = String(input.paper_context);
    expect(ctx).not.toContain("Recent conversation");
    expect(ctx).not.toContain("phones in class");
    expect(ctx).toContain("Assignment ask");
    expect(ctx).toContain("Section progress");
  });

  it("withoutRecentConversation leaves a block with no recent turns untouched", () => {
    const plain = "# Paper memory\n- Assignment ask: x";
    expect(withoutRecentConversation(plain)).toBe(plain);
  });

  it("the route builds Pau's input with replyInputFor", () => {
    const route = readFileSync("app/api/papers/[paperId]/coach/answer/route.ts", "utf8");
    expect(route).toContain("replyInputFor(");
  });

  it("the role prompt tells Pau the last turn is the one to answer", () => {
    const s = readFileSync("lib/coach/continuous-turn.ts", "utf8");
    expect(s).toMatch(/student's newest message/i);
  });
});

describe("#452: a repeated student message is still logged", () => {
  const at = "2026-12-14T06:46:47.017Z";
  const t = (id: string, who: "student" | "pau", text: string): ConversationTurn => ({ id, who, text, channel: "typed", sectionKey: null, at });
  const existing = [t("s1", "student", "What should my first body paragraph be about?"), t("p1", "pau", "Which angle?")];

  it("keeps the same words sent again after a reply", () => {
    const next = mergeConversationTurns(existing, [t("s2", "student", "What should my first body paragraph be about?"), t("p2", "pau", "Grades.")], 40, { keepRepeats: true });
    expect(next.map((x) => x.id)).toEqual(["s1", "p1", "s2", "p2"]);
  });
  it("still skips the very same turn id", () => {
    const next = mergeConversationTurns(existing, [t("s1", "student", "What should my first body paragraph be about?")], 40, { keepRepeats: true });
    expect(next).toHaveLength(2);
  });
  it("the saved-turns writer asks for repeats to be kept", () => {
    const s = readFileSync("lib/server/memory/paper-memory-store.ts", "utf8");
    expect(s).toContain("keepRepeats: true");
  });
});

describe("P3: the address follows Pau to the next section", () => {
  it("reads 'Next up: two or three body paragraphs' (colon, assignment-style title)", () => {
    const paras = ["Got it—the intro is yours now. Next up: two or three body paragraphs. Which angle do you want to open with?"];
    expect(announcedSectionFor(paras, doc)?.id).toBe("body");
  });
  it("still reads the older wording", () => {
    expect(announcedSectionFor(["Next up is the conclusion."], doc)?.id).toBe("concl");
  });
  it("moves to the next section when the student closes one and Pau names none", () => {
    expect(sectionAfterClosed({ doc, message: "The introduction is done." })?.id).toBe("body");
    expect(sectionAfterClosed({ doc, message: "The conclusion is done." })).toBeNull();
    expect(sectionAfterClosed({ doc, message: "What should my first body paragraph be about?" })).toBeNull();
  });
  it("the route falls back to the section after a closed one", () => {
    const route = readFileSync("app/api/papers/[paperId]/coach/answer/route.ts", "utf8");
    expect(route).toContain("sectionAfterClosed(");
  });
});
