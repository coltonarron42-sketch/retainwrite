import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseContinuousTurnOutput, planContinuousDocumentOps } from "@/lib/coach/continuous-turn";
import { focusSectionFor } from "@/lib/coach/continuous-progress";
import { splitSentences } from "@/lib/text/sentences";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";
import { refreshSharedDocument, resetSharedDocumentStoreForTests, seedSharedDocument } from "@/lib/papers/use-shared-document";

// Real turns from QA paper 248e56b1 after the #441 walk (read-only copy).
const AT = "2026-12-14T05:00:00.000Z";
const SECTIONS: [string, string][] = [
  ["intro", "introduction paragraph leading into topic and context"],
  ["summary-paragraph-of-professiona", "summary paragraph of professional text"],
  ["intro-2", "thesis statement presenting an arguable claim about effectiveness of methods"],
  ["body", "analysis section (body) of at least two to three full pages"],
  ["conclusion", "conclusion restating thesis and tying together claims"],
];
const SUMMARY = SECTIONS[1]![1];

function doc(): SharedPaperDocument {
  return {
    v: 1,
    paperId: "248e56b1",
    version: 7,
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
const turns: T[] = [
  { who: "student", text: "Next section please.", sectionKey: SUMMARY },
  { who: "pau", text: "Got it. Next up is the analysis section, where you show how Kozol's methods actually work on readers.", sectionKey: SUMMARY },
];
const MSG = "One example is the student who told Kozol that people think they are not worth anything.";

describe("P2 #442: the section follows Pau's stated move", () => {
  it("after 'Next up is the analysis section' the focus is the analysis", () => {
    expect(focusSectionFor({ doc: doc(), turns, message: MSG })?.id).toBe("body");
  });

  it("a student line saves to the analysis, not the summary the chat still shows", () => {
    const payload = parseContinuousTurnOutput({
      paras: ["ok"],
      paragraphIntent: "brainstorm_note",
      targetSectionId: "summary-paragraph-of-professiona",
    });
    const planned = planContinuousDocumentOps({
      doc: doc(),
      studentMessage: MSG,
      payload,
      sectionHint: SUMMARY,
      focusSectionId: focusSectionFor({ doc: doc(), turns, message: MSG })?.id ?? null,
    });
    // #489: a finished sentence is placed as the student's sentence; the section still follows Pau's stated move.
    const saved = [
      ...planned.pauOps.flatMap((o) => (o.type === "set_section_notes" ? [o.sectionId] : [])),
      ...planned.studentOps.flatMap((o) => (o.type === "insert_sentence" ? [o.sectionId] : [])),
    ];
    expect(saved).toEqual(["body"]);
  });

  it("the student naming a section wins over Pau's last move", () => {
    expect(focusSectionFor({ doc: doc(), turns, message: "My thesis is that Kozol's stories beat statistics for readers." })?.id).toBe("intro-2");
  });

  it("no stated move means no override", () => {
    expect(focusSectionFor({ doc: doc(), turns: [{ who: "pau", text: "Which story stuck with you?" }], message: MSG })).toBeNull();
  });

  it("'shift to the thesis next' counts as a move", () => {
    const t: T[] = [{ who: "pau", text: "If the summary paragraph feels done, we can shift to the thesis next." }];
    expect(focusSectionFor({ doc: doc(), turns: t, message: "Kozol's stories make his case more convincing than numbers." })?.id).toBe("intro-2");
  });
});

describe("P2 #442: sentence splitting keeps abbreviations together", () => {
  const cases: [string, string[]][] = [
    ["His tone is frustrated because almost nothing has changed since Brown v. Board.", ["His tone is frustrated because almost nothing has changed since Brown v. Board."]],
    ["Brown v. Board of Education was decided in 1954. It changed little.", ["Brown v. Board of Education was decided in 1954.", "It changed little."]],
    ["Dr. Kim studies the U.S. Senate. She writes often.", ["Dr. Kim studies the U.S. Senate.", "She writes often."]],
    ["The ruling came on Dec. 5 in the U.S. Court. Nobody was surprised.", ["The ruling came on Dec. 5 in the U.S. Court.", "Nobody was surprised."]],
  ];
  for (const [input, want] of cases) {
    it(input.slice(0, 40), () => expect(splitSentences(input)).toEqual(want));
  }
});

function docAt(extraSentences: number): SharedPaperDocument {
  let d = createEmptySharedDocument("race-paper");
  const ops: Parameters<typeof applyDocumentPatch>[0]["ops"] = [{ type: "add_section", id: "s1", title: "Summary", role: "other", status: "open" }];
  for (let i = 0; i < extraSentences; i += 1) ops.push({ type: "insert_sentence", sectionId: "s1", insertAt: i, text: `Line ${i}.` });
  const res = applyDocumentPatch({ current: d, revisions: [], baseVersion: 0, actor: "student", ops });
  if (!res.ok) throw new Error("fixture");
  d = res.document;
  return d;
}

describe("P2 #442: a slow older refresh never overwrites a newer Skeleton", () => {
  beforeEach(() => resetSharedDocumentStoreForTests());
  it("keeps the newest document when responses arrive out of order", async () => {
    const older = docAt(2);
    const newer = docAt(4);
    const resolvers: ((d: SharedPaperDocument) => void)[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push((d) => resolve(new Response(JSON.stringify({ ok: true, document: d }), { status: 200 })));
        }) as Promise<Response>,
    );
    const first = refreshSharedDocument("race-paper");
    const second = refreshSharedDocument("race-paper");
    resolvers[1]!(newer);
    await second;
    resolvers[0]!(older);
    await first;
    const now = seedSharedDocument("race-paper", {});
    expect(now.sections[0]?.sentences.length).toBe(4);
    vi.restoreAllMocks();
  });
});
