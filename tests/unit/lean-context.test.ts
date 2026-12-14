import { describe, expect, it } from "vitest";
import { buildContinuousCoachSystem, formatSkeletonContextForContinuousPrompt } from "@/lib/coach/continuous-turn";
import { recentConversationForPrompt, shapeContinuousReply, flowCheckAsk } from "@/lib/coach/continuous-progress";
import { continuousTurnStaysInChat } from "@/lib/coach/continuous-turn";
import { emptySectionLabels } from "@/lib/flow-checks/empty-sections";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import { continuousLogFields } from "@/lib/coach/continuous-log";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// Real Skeleton of QA paper 248e56b1 (read-only copy): the analysis section holds only a note.
const REAL = {"v":1,"paperId":"248e56b1-13ce-4782-af06-6bf54ca11aa4","version":10,"title":"Feeling the Gap: Kozol's Emotional Appeal","titleUpdatedBy":"pau","sections":[{"id":"intro","title":"introduction paragraph leading into topic and context","role":"intro","order":0,"status":"open","prose":"Kozol steps into that gap and shows that segregation is still there today.","sentences":[{"id":"fa4b50dc-e1e5-4e21-a635-a7a056d4e833","text":"Kozol steps into that gap and shows that segregation is still there today.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:48:48.615Z","updatedBy":"student"}],"notes":[{"id":"note_intro_1","text":"In my analysis I want to say Kozol uses the students' own words so readers feel the unfairness instead of just reading statistics.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:06:22.780Z","updatedBy":"pau"}],"sectionVersion":3,"lastStudentEditAt":"2026-12-14T04:48:48.615Z","updatedAt":"2026-12-14T05:06:22.780Z","updatedBy":"pau"},{"id":"summary-paragraph-of-professiona","title":"summary paragraph of professional text","role":"other","order":1,"status":"open","prose":"Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books. His tone is frustrated because almost nothing has changed since Brown v. Board.","sentences":[{"id":"eb39c31a-8fc7-468e-ac83-de070f18cb73","text":"Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:38.088Z","updatedBy":"student"},{"id":"908e3348-f2cc-4eb3-a6bd-e7badc5120ff","text":"His tone is frustrated because almost nothing has changed since Brown v.","order":1,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:41.737Z","updatedBy":"student"},{"id":"f0490610-f6dc-4bb6-bdfb-34b7510eab3f","text":"Board.","order":2,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:41.737Z","updatedBy":"student"}],"notes":[{"id":"note_summary-paragraph-of-professiona_1","text":"One example is the student who told Kozol that people think they are not worth anything.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:00:06.252Z","updatedBy":"pau"}],"sectionVersion":5,"lastStudentEditAt":"2026-12-14T04:59:41.737Z","updatedAt":"2026-12-14T05:00:06.252Z","updatedBy":"pau"},{"id":"intro-2","title":"thesis statement presenting an arguable claim about effectiveness of methods","role":"intro","order":2,"status":"open","prose":"Kozol's stories about real kids make his case against segregation more convincing than statistics alone.","sentences":[{"id":"5eaef7ee-e4b9-4ffd-8ccc-c467ff322e87","text":"Kozol's stories about real kids make his case against segregation more convincing than statistics alone.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T04:59:58.460Z","updatedBy":"student"}],"notes":[],"sectionVersion":2,"lastStudentEditAt":"2026-12-14T04:59:58.460Z","updatedAt":"2026-12-14T04:59:58.460Z","updatedBy":"student"},{"id":"body","title":"analysis section (body) of at least two to three full pages","role":"body","order":3,"status":"open","prose":"","sentences":[],"notes":[{"id":"note_body_1","text":"Kozol quotes a student who says the school makes him feel he isn't worth anything, and this shows segregation hurts students' sense of worth, just like Brown v. Board of Education argued.","addressed":false,"tone":"idea","updatedAt":"2026-12-14T05:19:55.533Z","updatedBy":"pau"}],"sectionVersion":2,"lastStudentEditAt":null,"updatedAt":"2026-12-14T05:19:55.533Z","updatedBy":"pau"},{"id":"conclusion","title":"conclusion restating thesis and tying together claims","role":"conclusion","order":4,"status":"open","prose":"Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.","sentences":[{"id":"3c93f458-0505-417c-9a6f-1b75820407eb","text":"Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.","order":0,"sourceIdeaIds":[],"updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"}],"notes":[],"sectionVersion":2,"lastStudentEditAt":"2026-12-14T05:46:54.341Z","updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"}],"updatedAt":"2026-12-14T05:46:54.341Z","updatedBy":"student"} as unknown as SharedPaperDocument;

describe("Lean role prompt with the non-negotiables", () => {
  const sys = buildContinuousCoachSystem({ mode: "answer", ghostGuidanceText: null });
  it("says Pau is an autonomous coach who helps the student move their own thinking and writing forward", () => {
    expect(sys).toMatch(/autonomous coach/i);
    expect(sys).toMatch(/their own thinking and writing/i);
  });
  it("keeps the non-negotiables: no ghostwriting, honest about the page, coursework first, may suggest sources", () => {
    expect(sys).toMatch(/never ghostwrite|never write .* for them/i);
    expect(sys).toMatch(/never agree with a line the student did not write/i);
    expect(sys).toMatch(/coursework/i);
    expect(sys).toMatch(/suggest sources/i);
  });
  it("drops the numbered rule list and the mode hint", () => {
    expect(sys).not.toMatch(/^14\. /m);
    expect(sys).not.toMatch(/This turn:/);
    expect(sys.length).toBeLessThan(3200);
  });
});

describe("Pau sees the real Skeleton and an uncut transcript", () => {
  it("the Skeleton context lists each section's sentences and notes, and marks a note-only section", () => {
    const ctx = JSON.stringify(formatSkeletonContextForContinuousPrompt(REAL));
    expect(ctx).toMatch(/Kozol steps into that gap/);
    expect(ctx).toMatch(/Kozol quotes a student who says the school makes him feel/);
    expect(ctx).toMatch(/has an idea, no sentences yet/);
  });
  it("a turn longer than 240 characters reaches Pau whole", () => {
    const long = "Kozol ".repeat(80).trim();
    const out = recentConversationForPrompt([{ who: "student", text: long }]);
    expect(out[0]!.text).toBe(long);
  });
  it("a question in the continuous chat stays in the chat instead of the reading search (QA after #449, 8 s turn)", () => {
    expect(continuousTurnStaysInChat({ continuous: true, message: "Can I build on my earlier line about school funding statistics?" })).toBe(true);
    expect(continuousTurnStaysInChat({ continuous: false, message: "Can I build on my earlier line about school funding statistics?" })).toBe(false);
  });
});

describe("Ride-along: a note-only section has an idea, no sentences yet", () => {
  it("Flow Check says exactly that", () => {
    const view = buildFlowSessionView({
      analysis: { v: 1, flags: [], at: 1 },
      progress: { v: 1, resolved: {} },
      sentences: [],
      mode: "work",
      paperId: "p",
      emptySections: emptySectionLabels(REAL),
    }) as Record<string, unknown>;
    expect(String(view.message)).toMatch(/analysis section has an idea, no sentences yet/i);
  });
  it("'Let's do Flow Check' says it too", () => {
    expect(flowCheckAsk({ message: "Let's do Flow Check.", doc: REAL })?.paras.join(" ")).toMatch(/analysis section has an idea, no sentences yet/i);
  });
});

describe("Ride-along: 'The introduction is done.' moves to the next section in order", () => {
  it("goes to the summary, not the analysis (QA after #449)", () => {
    const out = shapeContinuousReply({
      paras: ["The introduction paragraph leading into topic and context is finished, so we're moving to the analysis section.", "What's the next detail you want to add to the analysis section?"],
      message: "The introduction is done.",
      doc: REAL,
      turns: [],
      sectionHint: null,
    });
    expect(out.join(" ")).toMatch(/summary/i);
    expect(out.join(" ")).not.toMatch(/analysis/i);
  });
});

describe("Ride-along: turn timing is logged for every request", () => {
  it("log fields carry the path and total time", () => {
    const f = continuousLogFields({ usedFallback: false, retried: false, modelMs: 0, calls: 0, promptChars: 0, failure: null, path: "responses+web_search", totalMs: 7969 });
    expect(f.path).toBe("responses+web_search");
    expect(f.totalMs).toBe(7969);
  });
});
