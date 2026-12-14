import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildContinuousCaptureSystem,
  buildContinuousCoachSystem,
  CONTINUOUS_CAPTURE_SCHEMA,
  CONTINUOUS_REPLY_SCHEMA,
} from "@/lib/coach/continuous-turn";
import { pageCheckFor, progressForPau, skeletonConflictNote, withoutConflicts } from "@/lib/coach/continuous-progress";
import { CONTINUOUS_REPLY_FAILURE, runContinuousTurn, type ModelCall } from "@/lib/coach/continuous-run";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Strip run (A1, A3, A5, A6, A14 of the North Star conflict audit): no code replaces Pau's reply with fixed text.
// Real Skeleton of QA paper 248e56b1 (read-only copy): the analysis section holds only a note.
const REAL = {"v":1,"paperId":"248e56b1-13ce-4782-af06-6bf54ca11aa4","version":10,"title":"Feeling the Gap: Kozol's Emotional Appeal","titleUpdatedBy":"pau","sections":[{"id":"intro","title":"introduction paragraph leading into topic and context","role":"intro","order":0,"status":"open","prose":"Kozol steps into that gap and shows that segregation is still there today.","sentences":[{"id":"fa4b50dc-e1e5-4e21-a635-a7a056d4e833","text":"Kozol steps into that gap and shows that segregation is still there today.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:48:48.615Z","updatedBy":"student"}],"notes":[{"id":"note_intro_1","text":"In my analysis I want to say Kozol uses the students' own words so readers feel the unfairness instead of just reading statistics.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:06:22.780Z","updatedBy":"pau"}],"sectionVersion":3,"lastStudentEditAt":"2026-12-14T04:48:48.615Z","updatedAt":"2026-12-14T05:06:22.780Z","updatedBy":"pau"},{"id":"summary-paragraph-of-professiona","title":"summary paragraph of professional text","role":"other","order":1,"status":"open","prose":"Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books. His tone is frustrated because almost nothing has changed since Brown v. Board.","sentences":[{"id":"eb39c31a-8fc7-468e-ac83-de070f18cb73","text":"Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:38.088Z","updatedBy":"student"},{"id":"908e3348-f2cc-4eb3-a6bd-e7badc5120ff","text":"His tone is frustrated because almost nothing has changed since Brown v.","order":1,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:41.737Z","updatedBy":"student"},{"id":"f0490610-f6dc-4bb6-bdfb-34b7510eab3f","text":"Board.","order":2,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:41.737Z","updatedBy":"student"}],"notes":[{"id":"note_summary-paragraph-of-professiona_1","text":"One example is the student who told Kozol that people think they are not worth anything.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:00:06.252Z","updatedBy":"pau"}],"sectionVersion":5,"lastStudentEditAt":"2026-12-14T04:59:41.737Z","updatedAt":"2026-12-14T05:00:06.252Z","updatedBy":"pau"},{"id":"intro-2","title":"thesis statement presenting an arguable claim about effectiveness of methods","role":"intro","order":2,"status":"open","prose":"Kozol's stories about real kids make his case against segregation more convincing than statistics alone.","sentences":[{"id":"5eaef7ee-e4b9-4ffd-8ccc-c467ff322e87","text":"Kozol's stories about real kids make his case against segregation more convincing than statistics alone.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:58.460Z","updatedBy":"student"}],"notes":[],"sectionVersion":2,"lastStudentEditAt":"2026-12-14T04:59:58.460Z","updatedAt":"2026-12-14T04:59:58.460Z","updatedBy":"student"},{"id":"body","title":"analysis section (body) of at least two to three full pages","role":"body","order":3,"status":"open","prose":"","sentences":[],"notes":[{"id":"note_body_1","text":"Kozol quotes a student who says the school makes him feel he isn't worth anything, and this shows segregation hurts students' sense of worth, just like Brown v. Board of Education argued.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:19:55.533Z","updatedBy":"pau"}],"sectionVersion":2,"lastStudentEditAt":null,"updatedAt":"2026-12-14T05:19:55.533Z","updatedBy":"pau"},{"id":"conclusion","title":"conclusion restating thesis and tying together claims","role":"conclusion","order":4,"status":"open","prose":"Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.","sentences":[{"id":"3c93f458-0505-417c-9a6f-1b75820407eb","text":"Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"}],"notes":[],"sectionVersion":2,"lastStudentEditAt":"2026-12-14T05:46:54.341Z","updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"}],"updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"} as unknown as SharedPaperDocument;

const read = (p: string) => readFileSync(p, "utf8");
const emptyConclusion = (): SharedPaperDocument => {
  const d = JSON.parse(JSON.stringify(REAL)) as SharedPaperDocument;
  const c = d.sections.filter((s) => s.id === "conclusion")[0]!;
  c.sentences = [];
  c.prose = "";
  return d;
};

describe("A1/A3: the scripted reply text is gone from the source", () => {
  it("continuous-progress.ts has no reply templates or repeat-guard lead-ins", () => {
    const s = read("lib/coach/continuous-progress.ts");
    for (const bad of ["said enough about that part", "already on the table", "won't keep repeating", "Got it.", "Good, the", "CLOSERS", "MOVE_ON", "closingQuestion", "inOrderAfterDone", "Every part of your paper has your writing"]) {
      expect(s, bad).not.toContain(bad);
    }
  });
  it("continuous-turn.ts has no scripted fallback, repeat guard or rule list", () => {
    const s = read("lib/coach/continuous-turn.ts");
    for (const bad of ["fallbackContinuousTurn", "guardRepeatQuestion", "solid thread", "completely normal", "SECTION_QUESTIONS", "OPEN_QUESTIONS", "CONTINUOUS_BEHAVIOR_RULES", "exactly one question", "CONTINUOUS_COACH_SCHEMA"]) {
      expect(s, bad).not.toContain(bad);
    }
  });
  it("the answer route no longer shapes, guards or falls back with text", () => {
    const s = read("app/api/papers/[paperId]/coach/answer/route.ts");
    for (const bad of ["fallbackContinuousTurn", "guardRepeatQuestion", "shapeContinuousReply", '["Got it."]', "missingEarlierLine({"]) {
      expect(s, bad).not.toContain(bad);
    }
  });
});

describe("A5: Pau's reply form is one field, bookkeeping is a separate call", () => {
  it("the reply schema carries only the words Pau says", () => {
    expect(Object.keys(CONTINUOUS_REPLY_SCHEMA.properties)).toEqual(["paras"]);
  });
  it("the capture schema has no reply text and keeps the Skeleton fields", () => {
    const keys = Object.keys(CONTINUOUS_CAPTURE_SCHEMA.properties);
    expect(keys).not.toContain("paras");
    expect(keys).toEqual(expect.arrayContaining(["paragraphIntent", "targetSectionId", "studentTextToPlace", "noteUpdates", "readyForFlowCheck"]));
  });
  it("Pau's prompt has no field list, no numbered rules and no 'exactly one question'", () => {
    const sys = buildContinuousCoachSystem({ ghostGuidanceText: null });
    expect(sys).not.toMatch(/paragraphIntent|noteUpdates|studentTextToPlace|^\d+\. /m);
    expect(sys).not.toMatch(/exactly one question|question is optional/i);
    expect(sys).toMatch(/never ghostwrite/i);
  });
  it("the capture prompt describes bookkeeping only", () => {
    const sys = buildContinuousCaptureSystem();
    expect(sys).toMatch(/word for word|exact words/i);
    expect(sys).not.toMatch(/never ghostwrite|autonomous coach/i);
  });
});

describe("A6/A14: Pau's other prompts do not limit sources or force a question rule", () => {
  it("no prompt says to offer sources only when asked", () => {
    for (const f of ["lib/coach/pau-prompt.ts", "lib/coach/answer.ts"]) {
      const s = read(f);
      expect(s, f).not.toMatch(/Offer sources only when|Only after they asked for sources/);
    }
    expect(read("lib/coach/pau-prompt.ts")).toMatch(/suggest a source|suggest sources/i);
  });
  it("no prompt says a question is optional, and none says exactly one", () => {
    for (const f of ["lib/coach/pau-prompt.ts", "lib/coach/answer.ts", "lib/skeleton/pau-handoff-coach.ts", "app/api/papers/[paperId]/coach/answer/route.ts"]) {
      expect(read(f), f).not.toMatch(/A question is optional/);
    }
  });
});

describe("progressForPau: the app tracks progress and hands it to Pau as context", () => {
  it("'The introduction is done.' gives Pau the summary as the next section in outline order", () => {
    const p = progressForPau({ doc: REAL, turns: [], message: "The introduction is done.", sectionHint: null });
    expect(p.studentJustSaidDone).toMatch(/^introduction/i);
    expect(p.nextInOutlineOrder).toMatch(/^summary/i);
    expect(p.sections.map((s) => s.state)).toEqual([
      "has the student's sentences",
      "has the student's sentences",
      "has the student's sentences",
      "has an idea, no sentences yet",
      "has the student's sentences",
    ]);
  });
  it("carries the last question Pau asked, so she can see what she already asked", () => {
    const p = progressForPau({
      doc: REAL,
      turns: [{ who: "pau", text: "Nice. What example from Kozol do you want in the summary?" }],
      message: "ok",
      sectionHint: null,
    });
    expect(p.lastQuestionPauAsked).toBe("What example from Kozol do you want in the summary?");
  });
});

describe("skeletonConflictNote: a contradiction triggers a regenerate note, never a replacement", () => {
  it("flags 'finished' for a section holding none of the student's writing", () => {
    const note = skeletonConflictNote({ paras: ["The conclusion is finished, so what's next?"], doc: emptyConclusion(), message: "ok", priorStudentTexts: [] });
    expect(note).toMatch(/conclusion/i);
  });
  it("is quiet when the section really has the student's writing", () => {
    expect(skeletonConflictNote({ paras: ["The conclusion is finished, so what's next?"], doc: REAL, message: "ok", priorStudentTexts: [] })).toBeNull();
  });
  it("flags a claim about an earlier line nothing supports", () => {
    const note = skeletonConflictNote({
      paras: ["You already wrote a line about tuition vouchers, so you can build on it."],
      doc: REAL,
      message: "Can I build on my earlier line about school funding statistics?",
      priorStudentTexts: ["Kozol uses the students' own words."],
    });
    expect(note).toMatch(/earlier/i);
  });
  it("tells Pau up front when the student points to an earlier line that is not on the page, and stays quiet when it is", () => {
    const msg = "Can I build on my earlier line about school funding statistics?";
    expect(pageCheckFor({ message: msg, doc: REAL, priorStudentTexts: ["Kozol uses the students' own words."] })).toMatch(/funding statistics/i);
    expect(pageCheckFor({ message: "Can I build on my earlier line about the students' own words?", doc: REAL, priorStudentTexts: ["Kozol uses the students' own words."] })).toBeNull();
  });
  it("withoutConflicts drops only the false sentence and keeps Pau's other words", () => {
    const out = withoutConflicts({ paras: ["The conclusion is finished. The thesis reads clearly. What do you want to tighten?"], doc: emptyConclusion(), message: "ok", priorStudentTexts: [] });
    expect(out.join(" ")).toContain("The thesis reads clearly.");
    expect(out.join(" ")).not.toMatch(/conclusion is finished/i);
  });
});

describe("runContinuousTurn: Pau's words reach the student, or an honest error does", () => {
  const ok = (paras: string[]) => JSON.stringify({ paras });
  const capture = JSON.stringify({ directionChange: "none", paragraphIntent: "brainstorm_note", targetSectionId: "body", studentTextToPlace: "", noteUpdates: [], refinedTitle: "", titleRequestedByStudent: false, assignmentPatch: { requiredLength: "", dueDate: "", citationStyle: "", course: "", formattingRules: [] }, readyForFlowCheck: false });
  const base = { priorStudentTexts: [] as string[], replySystem: "R", captureSystem: "C", replyUser: {}, captureUser: {}, doc: REAL, message: "The introduction is done.", effort: "none" as const, replyMs: 1000, retryMs: 1000, clean: (p: string[]) => p };
  const stats = () => ({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null as string | null });

  it("keeps a repeated question as Pau wrote it (no replacement text)", async () => {
    const repeated = ["Which part of the analysis section feels least clear to you right now?"];
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => (a.schema.name === "pau_reply" ? { ok: true, text: ok(repeated) } : { ok: true, text: capture });
    const out = await runContinuousTurn({ ...base, call, stats: stats() });
    expect(out.paras).toEqual(repeated);
  });
  it("keeps Pau's reply when she moves to the summary and when the capture call fails", async () => {
    const reply = ["Great, the introduction is set. The summary is next. What stood out to you in the reading?"];
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => (a.schema.name === "pau_reply" ? { ok: true, text: ok(reply) } : { ok: false, reason: "timeout" });
    const out = await runContinuousTurn({ ...base, call, stats: stats() });
    expect(out.paras).toEqual(reply);
    expect(out.payload.paragraphIntent).toBe("none");
  });
  it("retries once when the first reply is empty", async () => {
    let n = 0;
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => {
      if (a.schema.name !== "pau_reply") return { ok: true, text: capture };
      n += 1;
      return n === 1 ? { ok: false, reason: "timeout" } : { ok: true, text: ok(["Second try worked."]) };
    };
    const s = stats();
    const out = await runContinuousTurn({ ...base, call, stats: s });
    expect(out.paras).toEqual(["Second try worked."]);
    expect(s.retried).toBe(true);
  });
  it("shows a short honest error, never coaching, when the model fails twice", async () => {
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => (a.schema.name === "pau_reply" ? { ok: false, reason: "timeout" } : { ok: true, text: capture });
    const s = stats();
    const out = await runContinuousTurn({ ...base, call, stats: s });
    expect(out.paras).toEqual(CONTINUOUS_REPLY_FAILURE);
    expect(out.failed).toBe(true);
    expect(s.usedFallback).toBe(true);
    expect(CONTINUOUS_REPLY_FAILURE.join(" ")).toMatch(/couldn't|try again/i);
    expect(CONTINUOUS_REPLY_FAILURE.join(" ")).not.toMatch(/\?/);
  });
  it("regenerates once, with the reason, when Pau calls an empty section finished", async () => {
    const extras: string[] = [];
    let n = 0;
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => {
      if (a.schema.name !== "pau_reply") return { ok: true, text: capture };
      extras.push(a.system);
      n += 1;
      return { ok: true, text: ok(n === 1 ? ["The conclusion is finished, nice."] : ["Your conclusion has no sentences yet. What do you want it to say?"]) };
    };
    const out = await runContinuousTurn({ ...base, doc: emptyConclusion(), call, stats: stats() });
    expect(out.paras[0]).toMatch(/no sentences yet/);
    expect(extras[1]).toMatch(/conclusion/i);
  });
  it("when the regenerate still contradicts the Skeleton, only the false sentence is removed", async () => {
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => (a.schema.name === "pau_reply" ? { ok: true, text: ok(["The conclusion is finished. Which claim comes first in the analysis?"]) } : { ok: true, text: capture });
    const out = await runContinuousTurn({ ...base, doc: emptyConclusion(), call, stats: stats() });
    expect(out.paras.join(" ")).toBe("Which claim comes first in the analysis?");
  });
  it("gives Pau the page check before she answers a pointer to a line that is not there", async () => {
    const users: string[] = [];
    const call: ModelCall = async (a: Parameters<ModelCall>[0]) => {
      if (a.schema.name === "pau_reply") users.push(a.user);
      return a.schema.name === "pau_reply" ? { ok: true, text: ok(["I don't see that line in your Skeleton or our chat."]) } : { ok: true, text: capture };
    };
    await runContinuousTurn({ ...base, message: "Can I build on my earlier line about school funding statistics?", call, stats: stats() });
    expect(users[0]).toMatch(/page_check/);
    expect(users[0]).toMatch(/funding statistics/);
  });
});
