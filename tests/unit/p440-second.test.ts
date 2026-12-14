import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { flowCheckAsk, shapeContinuousReply } from "@/lib/coach/continuous-progress";
import { missingEarlierLine } from "@/lib/coach/skeleton-claims";
import { emptySectionLabels, emptySectionLabelsFromSaves } from "@/lib/flow-checks/empty-sections";
import { buildFlowSessionView } from "@/lib/flow-checks/session-view";
import type { SharedPaperDocument } from "@/lib/papers/shared-document";

// The real Skeleton of QA paper 248e56b1 as it stood when QA ran Flow Check after #448 (read-only copy).
// The analysis section holds only a note; every other section has the student's sentences.
const REAL = {
  "v": 1,
  "paperId": "248e56b1-13ce-4782-af06-6bf54ca11aa4",
  "version": 10,
  "title": "Feeling the Gap: Kozol's Emotional Appeal",
  "titleUpdatedBy": "pau",
  "sections": [
    {
      "id": "intro",
      "title": "introduction paragraph leading into topic and context",
      "role": "intro",
      "order": 0,
      "status": "open",
      "prose": "Kozol steps into that gap and shows that segregation is still there today.",
      "sentences": [
        {
          "id": "fa4b50dc-e1e5-4e21-a635-a7a056d4e833",
          "text": "Kozol steps into that gap and shows that segregation is still there today.",
          "order": 0,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T04:48:48.615Z",
          "updatedBy": "student"
        }
      ],
      "notes": [
        {
          "id": "note_intro_1",
          "text": "In my analysis I want to say Kozol uses the students' own words so readers feel the unfairness instead of just reading statistics.",
          "addressed": false,
          "tone": "idea",
          "updatedAt": "2026-12-14T05:06:22.780Z",
          "updatedBy": "pau"
        }
      ],
      "sectionVersion": 3,
      "lastStudentEditAt": "2026-12-14T04:48:48.615Z",
      "updatedAt": "2026-12-14T05:06:22.780Z",
      "updatedBy": "pau"
    },
    {
      "id": "summary-paragraph-of-professiona",
      "title": "summary paragraph of professional text",
      "role": "other",
      "order": 1,
      "status": "open",
      "prose": "Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books. His tone is frustrated because almost nothing has changed since Brown v. Board.",
      "sentences": [
        {
          "id": "eb39c31a-8fc7-468e-ac83-de070f18cb73",
          "text": "Kozol visited schools where kids sat in crowded classrooms with broken heaters and old books.",
          "order": 0,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T04:59:38.088Z",
          "updatedBy": "student"
        },
        {
          "id": "908e3348-f2cc-4eb3-a6bd-e7badc5120ff",
          "text": "His tone is frustrated because almost nothing has changed since Brown v.",
          "order": 1,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T04:59:41.737Z",
          "updatedBy": "student"
        },
        {
          "id": "f0490610-f6dc-4bb6-bdfb-34b7510eab3f",
          "text": "Board.",
          "order": 2,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T04:59:41.737Z",
          "updatedBy": "student"
        }
      ],
      "notes": [
        {
          "id": "note_summary-paragraph-of-professiona_1",
          "text": "One example is the student who told Kozol that people think they are not worth anything.",
          "addressed": false,
          "tone": "idea",
          "updatedAt": "2026-12-14T05:00:06.252Z",
          "updatedBy": "pau"
        }
      ],
      "sectionVersion": 5,
      "lastStudentEditAt": "2026-12-14T04:59:41.737Z",
      "updatedAt": "2026-12-14T05:00:06.252Z",
      "updatedBy": "pau"
    },
    {
      "id": "intro-2",
      "title": "thesis statement presenting an arguable claim about effectiveness of methods",
      "role": "intro",
      "order": 2,
      "status": "open",
      "prose": "Kozol's stories about real kids make his case against segregation more convincing than statistics alone.",
      "sentences": [
        {
          "id": "5eaef7ee-e4b9-4ffd-8ccc-c467ff322e87",
          "text": "Kozol's stories about real kids make his case against segregation more convincing than statistics alone.",
          "order": 0,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T04:59:58.460Z",
          "updatedBy": "student"
        }
      ],
      "notes": [],
      "sectionVersion": 2,
      "lastStudentEditAt": "2026-12-14T04:59:58.460Z",
      "updatedAt": "2026-12-14T04:59:58.460Z",
      "updatedBy": "student"
    },
    {
      "id": "body",
      "title": "analysis section (body) of at least two to three full pages",
      "role": "body",
      "order": 3,
      "status": "open",
      "prose": "",
      "sentences": [],
      "notes": [
        {
          "id": "note_body_1",
          "text": "Kozol quotes a student who says the school makes him feel he isn't worth anything, and this shows segregation hurts students' sense of worth, just like Brown v. Board of Education argued.",
          "addressed": false,
          "tone": "idea",
          "updatedAt": "2026-12-14T05:19:55.533Z",
          "updatedBy": "pau"
        }
      ],
      "sectionVersion": 2,
      "lastStudentEditAt": null,
      "updatedAt": "2026-12-14T05:19:55.533Z",
      "updatedBy": "pau"
    },
    {
      "id": "conclusion",
      "title": "conclusion restating thesis and tying together claims",
      "role": "conclusion",
      "order": 4,
      "status": "open",
      "prose": "Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.",
      "sentences": [
        {
          "id": "3c93f458-0505-417c-9a6f-1b75820407eb",
          "text": "Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.",
          "order": 0,
          "sourceIdeaIds": [],
          "updatedAt": "2026-12-14T05:46:54.341Z",
          "updatedBy": "student"
        }
      ],
      "notes": [],
      "sectionVersion": 2,
      "lastStudentEditAt": "2026-12-14T05:46:54.341Z",
      "updatedAt": "2026-12-14T05:46:54.341Z",
      "updatedBy": "student"
    }
  ],
  "updatedAt": "2026-12-14T05:46:54.341Z",
  "updatedBy": "student"
} as unknown as SharedPaperDocument;

const PRIOR_STUDENT = [
  "In my analysis I want to say Kozol uses the students' own words so readers feel the unfairness instead of just reading statistics.",
  "Kozol quotes a student who says the school makes him feel he isn't worth anything, and this shows segregation hurts students' sense of worth, just like Brown v. Board of Education argued.",
  "Kozol's emotional appeal works because it makes the gap between schools feel personal to the reader.",
];

describe("P2 #440 (second repeat): Flow Check reads the real Skeleton", () => {
  it("a section holding only a note has none of the student's writing", () => {
    expect(emptySectionLabels(REAL)).toEqual(["analysis section has an idea, no sentences yet"]);
  });
  it("the saved rows give the same list", () => {
    expect(emptySectionLabelsFromSaves([{ field_key: "shared_document", draft_text: JSON.stringify(REAL) }])).toEqual(["analysis section has an idea, no sentences yet"]);
  });
  it("'Let's do Flow Check' names the note-only analysis section", () => {
    const ask = flowCheckAsk({ message: "Let's do Flow Check.", doc: REAL });
    expect(ask?.paras.join(" ")).toMatch(/analysis section has an idea, no sentences yet/);
  });
  it("the view names it and offers no export", () => {
    const view = buildFlowSessionView({
      analysis: { v: 1, flags: [], at: 1 },
      progress: { v: 1, resolved: {} },
      sentences: [],
      mode: "work",
      paperId: "p",
      emptySections: emptySectionLabels(REAL),
    }) as Record<string, unknown>;
    expect(String(view.message)).toMatch(/analysis section has an idea, no sentences yet/i);
    expect(JSON.stringify(view)).not.toMatch(/flow-clean|exportChoices/);
  });
});

describe("P2 #440 (second repeat): a made-up earlier line is not accepted", () => {
  it("QA after #448: 'my earlier line about school funding statistics' with the real Skeleton and history", () => {
    const out = missingEarlierLine({
      message: "Can I build on my earlier line about school funding statistics?",
      doc: REAL,
      priorStudentTexts: PRIOR_STUDENT,
    });
    expect(out?.[0]).toMatch(/don't see an earlier line about school funding statistics/);
  });
  it("a real earlier line about the student quote is kept", () => {
    expect(
      missingEarlierLine({ message: "Can I build on my earlier line about the student quote?", doc: REAL, priorStudentTexts: PRIOR_STUDENT }),
    ).toBeNull();
  });
  it("a real earlier line about emotional appeal is kept", () => {
    expect(
      missingEarlierLine({ message: "Can I build on my earlier line about Kozol's emotional appeal?", doc: REAL, priorStudentTexts: PRIOR_STUDENT }),
    ).toBeNull();
  });
});

describe("P3: no 'finished' for a section with none of the student's writing", () => {
  it("QA after #448: 'Analysis is done. Next is the conclusion.' before the conclusion had writing", () => {
    const before = JSON.parse(JSON.stringify(REAL)) as SharedPaperDocument;
    const concl = before.sections.filter((s) => s.id === "conclusion")[0]!;
    concl.sentences = [];
    concl.prose = "";
    const out = shapeContinuousReply({
      paras: ["Got it. The conclusion is finished, so we're moving on.", "What's the next detail you want to add to the conclusion?"],
      message: "Analysis is done. Next is the conclusion.",
      doc: before,
      turns: [],
    });
    expect(out.join(" ")).not.toMatch(/conclusion is finished/i);
    expect(out.join(" ")).toMatch(/conclusion has none of your writing yet/i);
  });
  it("a section that has writing keeps Pau's wording", () => {
    const out = shapeContinuousReply({
      paras: ["Got it. The conclusion is finished, so we're moving on.", "What next?"],
      message: "The conclusion is done.",
      doc: REAL,
      turns: [],
    });
    expect(out.join(" ")).not.toMatch(/none of your writing yet/i);
  });
});

describe("P3: the chat is not stale after returning from Flow Check", () => {
  it("the chat seeds from the live conversation kept while the page is open", () => {
    const src = readFileSync("components/stages/chat/continuous-coach-chat.tsx", "utf8");
    expect(src).toMatch(/liveTurnsByPaper/);
    expect(src).toMatch(/liveTurnsByPaper\.set\(paperId, turns\)/);
  });
});
