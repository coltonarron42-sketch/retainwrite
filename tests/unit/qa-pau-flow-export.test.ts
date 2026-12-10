import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyRequirements } from "@/lib/assignment/schema";
import { showDraftingFlowRecheck, flowChecksPortalOpen, allConfirmedSectionsHaveSavedText } from "@/lib/drafting/flow-recheck";
import { textMatchesCoachingExample } from "@/lib/flow-checks/example-paste-guard";
import { flattenPaperSentences } from "@/lib/flow-checks/paper-sentences";
import { gradePaperHeuristic } from "@/lib/pau-grade/grade-heuristic";
import { improvementHintForSection } from "@/lib/pau-grade/improvement-hint";
import { pauGradeOverallReasoning } from "@/lib/pau-grade/overall-reasoning";
import { studentPaperWithPauGrade } from "@/lib/pau-grade/grade-export";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";
import {
  coachingPasteBlocklist,
  flowCheckExamplesFromAnalysis,
  pauGradeExamplesFromHistory,
} from "@/lib/papers/coaching-paste-blocklist";
import { studentPaperFromSaved } from "@/lib/papers/student-paper";

const sections = [
  { key: "body1", title: "Body", kind: "body", status: "confirmed" },
  { key: "intro", title: "Intro", kind: "intro", status: "confirmed" },
  { key: "end", title: "End", kind: "conclusion", status: "confirmed" },
];

describe("QA production fixes #261 #265 #266 #267", () => {
  it("#261 re-check stays open after edits and drafting shows Check for flow", () => {
    const drafts = { body1: "A body paragraph.", intro: "Intro line.", end: "End line." };
    expect(allConfirmedSectionsHaveSavedText(sections, drafts)).toBe(true);
    expect(
      flowChecksPortalOpen({
        resumeScreen: "drafting",
        hasStoredAnalysis: true,
        sections,
        drafts,
      }),
    ).toBe(true);
    expect(
      showDraftingFlowRecheck({
        focusSection: "body1",
        sections,
        drafts,
        hasStoredAnalysis: true,
        sectionHasText: true,
      }),
    ).toBe(true);
    expect(readFileSync("app/app/papers/[paperId]/flow-checks/page.tsx", "utf8")).toContain("flowChecksPortalOpen");
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("data-check-flow-recheck");
  });

  it("#265 blocks paste from older grade snapshots and flow hints", () => {
    const older = "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.";
    const newer = "After the seedlings took root in the first bed, the next plot needed compost before we planted the beans.";
    const history: PauGradeHistory = {
      v: 1,
      snapshots: [
        {
          v: 1,
          at: 1,
          totalPercent: 50,
          reasoning: "r",
          basis: "student_goals",
          sections: [
            {
              sectionKey: "body1",
              title: "Body",
              scorePercent: 50,
              note: "n",
              meetsBar: false,
              improvementHint: {
                structureNote: "s",
                leadIn: "l",
                exampleSentence: older,
                exampleProtected: false,
              },
            },
          ],
        },
        {
          v: 1,
          at: 2,
          totalPercent: 60,
          reasoning: "r2",
          basis: "student_goals",
          sections: [
            {
              sectionKey: "body1",
              title: "Body",
              scorePercent: 60,
              note: "n2",
              meetsBar: false,
              improvementHint: {
                structureNote: "s",
                leadIn: "l",
                exampleSentence: newer,
                exampleProtected: false,
              },
            },
          ],
        },
      ],
    };
    const blocklist = coachingPasteBlocklist([
      pauGradeExamplesFromHistory(history),
      flowCheckExamplesFromAnalysis({
        v: 1,
        at: 1,
        flags: [
          {
            id: "f1",
            type: "transition",
            sectionKey: "intro",
            sentenceIndex: 0,
            reason: "r",
            transitionHint: "Bridge line for the next paragraph on garden planning.",
          },
        ],
      }),
    ]);
    expect(blocklist).toContain(older);
    expect(textMatchesCoachingExample(older, blocklist)).toBe(true);
    expect(readFileSync("lib/papers/load-coaching-paste-blocklist.ts", "utf8")).toContain("pauGradeExamplesFromHistory");
  });

  it("#265 rotates distinct off-topic examples per section", () => {
    const used = new Set<string>();
    const a = improvementHintForSection({
      kind: "body",
      thesis: "t",
      sentences: [],
      sectionIndex: 0,
      usedExamples: used,
    });
    const b = improvementHintForSection({
      kind: "body",
      thesis: "t",
      sentences: [],
      sectionIndex: 1,
      usedExamples: used,
    });
    expect(a.exampleSentence).not.toBe(b.exampleSentence);
  });

  it("#266 overall reasoning calls empty sections empty instead of critiquing", () => {
    const reasoning = pauGradeOverallReasoning({
      modelReasoning: "The introduction lacks a clear hook and evidence.",
      sections: [{ sectionKey: "intro", title: "Intro", scorePercent: 0, note: "empty", meetsBar: false }],
      drafts: { intro: "", body1: "Body text here." },
    });
    expect(reasoning).toMatch(/Your Intro is empty \(0%\)/i);
    expect(reasoning).not.toMatch(/lacks a clear hook/i);
  });

  it("#267 dashboard shows clean export and separate hand-graded downloads when graded", () => {
    const dash = readFileSync("components/app/dashboard.tsx", "utf8");
    expect(dash).toContain("data-paper-export");
    expect(dash).toContain("HandGradedExportActions");
    expect(dash).not.toMatch(/ExportActions[\s\S]*withGrade=\{paper\.latest_grade_percent/);
    const exportRoute = readFileSync("app/api/papers/[paperId]/export/route.ts", "utf8");
    expect(exportRoute).not.toContain("readPauGradeDeliverable");
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/hand-export/route.ts", "utf8")).toContain(
      "readPauGradeDeliverable",
    );
    const student = studentPaperFromSaved({
      title: "T",
      sections: [{ key: "intro", title: "Intro", status: "confirmed", ideas: ["Locked idea only."] }],
      drafts: {},
      studentSavedOnly: true,
    });
    expect(student.sections.find((row) => row.title === "Intro")?.text).toBe("");
    const snap: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 40,
      reasoning: "Graded section by section. Your Intro is empty (0%).",
      basis: "student_goals",
      sections: [{ sectionKey: "intro", title: "Intro", scorePercent: 0, note: "Empty.", meetsBar: false }],
    };
    const withGrade = studentPaperWithPauGrade(student, snap);
    expect(withGrade.sections[0]?.title).toBe("Pau's grade");
    expect(withGrade.sections[0]?.text).toContain("40%");
  });

  it("#266 heuristic empty section stays at 0%", () => {
    const sentences = flattenPaperSentences({
      sections: sections.map((s) => ({ ...s, ideas: ["idea"] })),
      drafts: { body1: "Words " + "here ".repeat(20), intro: "", end: "End." },
    });
    const snap = gradePaperHeuristic({
      sections,
      drafts: { body1: "Words " + "here ".repeat(20), intro: "", end: "End." },
      requirements: emptyRequirements(),
      thesis: "T",
      sentences,
      storyAngle: "",
    });
    expect(snap.sections.find((row) => row.sectionKey === "intro")?.scorePercent).toBe(0);
  });
});