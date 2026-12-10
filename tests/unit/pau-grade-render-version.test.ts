import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  deliverableMatchesSnapshot,
  HAND_GRADED_RENDER_VERSION,
  type PauGradeDeliverableRecord,
} from "@/lib/pau-grade/deliverable-types";

const SNAPSHOT_AT = 1796880153373;

function readyRecord(overrides: Partial<PauGradeDeliverableRecord> = {}): PauGradeDeliverableRecord {
  return {
    v: 1,
    snapshotAt: SNAPSHOT_AT,
    ink: "blue",
    status: "ready",
    generatedAt: 1,
    pdfBase64: "cGRm",
    docxBase64: "ZG9jeA==",
    ...overrides,
  };
}

describe("hand-graded render version (#351)", () => {
  it("treats a missing or old renderVersion as stale", () => {
    expect(deliverableMatchesSnapshot(readyRecord(), SNAPSHOT_AT)).toBe(false);
    expect(deliverableMatchesSnapshot(readyRecord({ renderVersion: 1 }), SNAPSHOT_AT)).toBe(false);
  });

  it("reuses a record that matches the current render version", () => {
    expect(
      deliverableMatchesSnapshot(readyRecord({ renderVersion: HAND_GRADED_RENDER_VERSION }), SNAPSHOT_AT),
    ).toBe(true);
  });

  it("mounts HandGradedExportActions only once in chat source", () => {
    const report = readFileSync("components/stages/chat/pau-grade-report-card.tsx", "utf8");
    const inchat = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    const improve = readFileSync("components/stages/chat/pau-grade-improve-walk.tsx", "utf8");
    expect(report).not.toContain("data-pau-grade-pdf-ready");
    expect((inchat.match(/<HandGradedExportActions/g) ?? []).length).toBe(1);
    expect(improve).not.toContain("HandGradedExportActions");
  });
});