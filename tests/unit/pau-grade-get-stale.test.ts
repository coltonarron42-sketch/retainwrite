import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildPauGradeApiPayload } from "@/lib/pau-grade/api-response";
import { paperHasSavedStudentSentence } from "@/lib/pau-grade/grade-eligibility";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { hashSectionSavedText, sectionTextHashes } from "@/lib/papers/section-text-hash";

const gradeSections = [
  { key: "intro", title: "Intro", kind: "intro", status: "confirmed" as const },
  { key: "body1", title: "Body", kind: "body", status: "confirmed" as const },
];

describe("GET /pau-grade outOfDate", () => {
  const baseSnapshot = (hashes: Record<string, string>): PauGradeSnapshot => ({
    v: 1,
    at: 1,
    totalPercent: 80,
    reasoning: "r",
    basis: "student_goals",
    sections: [],
    sectionHashes: hashes,
  });

  it("returns outOfDate false when section hashes match saved text", () => {
    const drafts = { intro: "Hello.", body1: "Body text." };
    const hashes = sectionTextHashes(gradeSections, drafts);
    const payload = buildPauGradeApiPayload({
      snapshot: baseSnapshot(hashes),
      historyCount: 1,
      currentHashes: hashes,
    });
    expect(payload.outOfDate).toBe(false);
  });

  it("returns outOfDate true when saved text changed since the grade", () => {
    const gradedDrafts = { intro: "Hello.", body1: "Body text." };
    const currentDrafts = { intro: "Hello.", body1: "Body text edited." };
    const gradedHashes = sectionTextHashes(gradeSections, gradedDrafts);
    const currentHashes = sectionTextHashes(gradeSections, currentDrafts);
    expect(hashSectionSavedText(gradedDrafts.body1!)).not.toBe(hashSectionSavedText(currentDrafts.body1!));
    const payload = buildPauGradeApiPayload({
      snapshot: baseSnapshot(gradedHashes),
      historyCount: 2,
      currentHashes,
    });
    expect(payload.outOfDate).toBe(true);
  });

  it("route GET builds server-side outOfDate from current hashes", () => {
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toContain("buildPauGradeApiPayload");
    expect(route).toContain("pauGradeContextFromAutosaves");
    expect(readFileSync("lib/pau-grade/api-response.ts", "utf8")).toContain("outOfDate");
  });
});

describe("Pau grade in-chat UX", () => {
  it("loads stored grade on mount via useEffect", () => {
    const source = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    expect(source).toContain("useEffect");
    expect(source).toMatch(/void loadLatest\(\)/);
    expect(source).toContain("data-pau-grade-stored-card");
    expect(source).not.toContain("gradedRevision");
  });

  it("shows request chip without flow analysis when saved prose exists", () => {
    expect(
      paperHasSavedStudentSentence(
        [{ key: "body1", status: "confirmed" }],
        { body1: "A saved student sentence." },
      ),
    ).toBe(true);
    expect(paperHasSavedStudentSentence([{ key: "body1", status: "confirmed" }], { body1: "" })).toBe(false);
    const drafting = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(drafting).toContain("paperHasSavedStudentSentence");
    expect(drafting).toContain("pauGradeEligible");
    expect(drafting).not.toContain("showPauGrade={hasStoredFlowAnalysis}");
  });
});