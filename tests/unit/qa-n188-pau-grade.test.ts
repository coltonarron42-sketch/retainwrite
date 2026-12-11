import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import {
  isUnauthorizedDeliverableResponse,
  shouldSkipPauGradeDeliverableFetch,
} from "@/lib/pau-grade/deliverable-client";
import { pauGradeSeedFromAutosaves } from "@/lib/pau-grade/seed-from-autosaves";
describe("QA n=188 Pau grade follow-ups", () => {
  it("seeds stored grade from autosaves like GET /pau-grade", () => {
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 42,
      totalPercent: 77,
      reasoning: "Solid",
      basis: "rubric",
      sections: [{ sectionKey: "intro", title: "Introduction", scorePercent: 77, note: "n", meetsBar: true }],
      snapshotSource: "ai_checker",
    };
    const history = { v: 1 as const, snapshots: [snapshot] };
    const seed = pauGradeSeedFromAutosaves([
      { field_key: PAU_GRADE_HISTORY_KEY, draft_text: JSON.stringify(history) },
      {
        field_key: "loop_session",
        draft_text: JSON.stringify({
          sections: [{ key: "intro", title: "Introduction", kind: "intro", status: "confirmed" }],
        }),
      },
      { field_key: "draft:intro", draft_text: "Intro sentence here." },
    ]);
    expect(seed?.snapshot.totalPercent).toBe(77);
    expect(seed?.snapshot.snapshotSource).toBe("ai_checker");
    expect(seed?.outOfDate).toBe(false);
  });

  it("draft path passes server grade seed into Pau grade chat", () => {
    const draftPage = readFileSync("app/app/papers/[paperId]/draft/page.tsx", "utf8");
    const chat = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    const portal = readFileSync("lib/papers/load.ts", "utf8");
    expect(portal).toContain("pauGradeSeedFromAutosaves");
    expect(draftPage).toContain("initialPauGrade={portal.pauGradeSeed}");
    expect(chat).toContain("initialGrade");
  });

  it("checker claim uses a full navigation so grade seed renders on first load", () => {
    const claim = readFileSync("components/ai-checker/ai-checker-claim-client.tsx", "utf8");
    expect(claim).toContain("window.location.assign(data.redirectUrl)");
  });

  it("skips hand-graded deliverable fetch after logout", async () => {
    const { markSignedOut, clearSignedOut } = await import("@/lib/session/signedOut");
    clearSignedOut();
    expect(shouldSkipPauGradeDeliverableFetch()).toBe(false);
    markSignedOut();
    expect(shouldSkipPauGradeDeliverableFetch()).toBe(true);
    expect(isUnauthorizedDeliverableResponse(401)).toBe(true);
    expect(isUnauthorizedDeliverableResponse(200)).toBe(false);
    clearSignedOut();
    const hand = readFileSync("components/papers/hand-graded-export-actions.tsx", "utf8");
    expect(hand).toContain("shouldSkipPauGradeDeliverableFetch");
    expect(hand).toContain("onSignedOut");
  });
});