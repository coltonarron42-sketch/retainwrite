import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answersFromDrafts, pastLinesFromDrafts } from "@/lib/stage1/intake-resume";

const drafts = [
  { fieldKey: "stage1:interest_1", text: "I love running trails with my dog.", submitted: true, updatedAt: "2026-12-01T10:00:00.000Z" },
  { fieldKey: "stage1:material_check", text: "I read the Nadella chapter twice.", submitted: true, updatedAt: "2026-12-01T10:05:00.000Z" },
  { fieldKey: "stage1:stance_early", text: "I think servant leadership works best.", submitted: true, updatedAt: "2026-12-01T10:09:00.000Z" },
  { fieldKey: "stage1:decision_why", text: "   ", submitted: true, updatedAt: "2026-12-01T10:11:00.000Z" },
  { fieldKey: "stage1:leader_pick", text: "typed but never sent", submitted: false, updatedAt: "2026-12-01T10:12:00.000Z" },
  { fieldKey: "draft:body", text: "A body section.", submitted: true, updatedAt: "2026-12-01T10:13:00.000Z" },
  { fieldKey: "chat_log", text: "[]", submitted: false, updatedAt: "2026-12-01T10:14:00.000Z" },
];

describe("Phase 6 ride-along: a reload restores every saved Stage 1 answer from the server", () => {
  it("rebuilds all submitted, non-empty stage1 answers in the order they were saved", () => {
    const answers = answersFromDrafts([...drafts].reverse());
    expect(answers.map((a) => a.questionId)).toEqual(["interest_1", "material_check", "stance_early"]);
    expect(answers.map((a) => a.answerText)).toEqual([
      "I love running trails with my dog.",
      "I read the Nadella chapter twice.",
      "I think servant leadership works best.",
    ]);
    for (const a of answers) {
      expect(Object.keys(a)).toHaveLength(5);
      expect(typeof a.questionText).toBe("string");
      expect(a.isVoiceSample).toBe(false);
    }
  });

  it("ignores unsent, blank, and non-stage1 rows, and tolerates no drafts", () => {
    expect(answersFromDrafts(undefined)).toEqual([]);
    expect(answersFromDrafts([])).toEqual([]);
    expect(answersFromDrafts(drafts.filter((d) => !d.fieldKey.startsWith("stage1:")))).toEqual([]);
  });

  it("AssignmentIntake hydrates answers from the saved drafts, not an empty list plus this device's last answer", () => {
    const src = readFileSync("components/stages/stage1/assignment-intake.tsx", "utf8");
    expect(src).toContain("answersFromDrafts(loaded.drafts)");
    expect(src).not.toMatch(/answers: \[\],\s*\n\s*resume: loaded\.resume/);
  });

  it("the history drawer falls back to saved answers when no past lines were stored", () => {
    const src = readFileSync("components/chat/history-drawer.tsx", "utf8");
    expect(src).toContain("pastLinesFromDrafts");
    const lines = pastLinesFromDrafts(drafts);
    expect(lines.filter((l) => l.who === "you")).toHaveLength(3);
  });
});
