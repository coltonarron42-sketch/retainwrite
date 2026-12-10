// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AI_CHECKER_MAX_RUBRIC_CHARS, AI_CHECKER_MIN_WORDS } from "@/lib/ai-checker/limits";
import {
  pauGradeShouldFullRegradeAfterAiCheckerClaim,
  sanitizeAiCheckerClaimSnapshot,
} from "@/lib/ai-checker/sanitize-claim-snapshot";
import { newAiCheckerClaimToken } from "@/lib/ai-checker/pending-claim";
import { loopSessionMarksAiCheckerClaim } from "@/lib/ai-checker/claim-markers";
import { PauGradeReportCard } from "@/components/stages/chat/pau-grade-report-card";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const minimalDraft = `${"word ".repeat(AI_CHECKER_MIN_WORDS)}`.trim();
const CLAIM_TOKEN = "a1b2c3d4-e5f6-4789-a012-3456789abcde";

describe("AI checker PR361 review fixes", () => {
  it("(1) section notes always; criteria rows default expanded in checker result", () => {
    const result = readFileSync("components/ai-checker/ai-checker-grade-result.tsx", "utf8");
    expect(result).not.toMatch(/!snapshot\.criteria\?\.length && snapshot\.sections/);
    expect(result).toContain("criteriaExpandedByDefault");
    expect(readFileSync("components/stages/chat/pau-grade-report-card.tsx", "utf8")).toContain(
      "defaultExpanded={criteriaExpandedByDefault}",
    );
  });

  it("(1) renders What works when criteriaExpandedByDefault", async () => {
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 0,
      totalPercent: 70,
      reasoning: "",
      basis: "rubric",
      sections: [],
      criteria: [
        {
          name: "Thesis",
          weight: 30,
          scorePercent: 60,
          works: "Clear claim.",
          missing: "Sharpen hook.",
          where: "Intro",
          why: "Readers need context.",
          sectionKeys: ["intro"],
        },
      ],
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(
        createElement(PauGradeReportCard, {
          snapshot,
          criteriaExpandedByDefault: true,
          theme: "nightLibrary",
          readOnly: true,
        }),
      );
      await Promise.resolve();
    });
    expect(document.body.textContent).toContain("What works:");
    expect(document.body.textContent).toContain("Clear claim.");
    act(() => root.unmount());
    document.body.innerHTML = "";
  });

  it("(2) claim client shows CheckoutOptions on 402 and keeps pending claim until success", () => {
    const src = readFileSync("components/ai-checker/ai-checker-claim-client.tsx", "utf8");
    expect(src).toContain("CheckoutOptions");
    expect(src).toContain("data-ai-checker-claim-paywall");
    expect(src).toContain("res.status === 402");
    expect(src).toContain("afterCheckoutPath={AI_CHECKER_CLAIM_PATH}");
    expect(src).toContain("AI_CHECKER_CLAIM_402_MAX_ATTEMPTS");
    expect(src).toMatch(
      /for \(let attempt = 0; attempt < AI_CHECKER_CLAIM_402_MAX_ATTEMPTS; attempt\+\+\)[\s\S]*res\.status === 402[\s\S]*AI_CHECKER_CLAIM_402_RETRY_MS[\s\S]*setPhase\("paywall"\)/,
    );
  });
});

describe("AI checker forged grade hardening", () => {
  it("(5) stamps ai_checker, clamps percent, and flags full regrade", () => {
    const cleaned = sanitizeAiCheckerClaimSnapshot({
      v: 1,
      at: 1,
      totalPercent: 500,
      reasoning: "",
      basis: "rubric",
      sections: [],
      criteria: Array.from({ length: 50 }, (_, i) => ({
        name: `C${i}`,
        weight: 10,
        scorePercent: i,
        works: "",
        missing: "",
        where: "",
        why: "",
        sectionKeys: [],
      })),
    } as PauGradeSnapshot);
    expect(cleaned.snapshotSource).toBe("ai_checker");
    expect(cleaned.totalPercent).toBe(100);
    expect(cleaned.criteria?.length).toBeLessThanOrEqual(40);
    expect(pauGradeShouldFullRegradeAfterAiCheckerClaim(cleaned)).toBe(true);
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toContain("pauGradeShouldFullRegradeAfterAiCheckerClaim");
  });

  it("(6) fallback claim token is uuid-shaped", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) arr[i] = (i + 3) % 256;
        return arr;
      },
    });
    const token = newAiCheckerClaimToken();
    vi.unstubAllGlobals();
    expect(token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("loop session marker detects checker claims", () => {
    expect(loopSessionMarksAiCheckerClaim(JSON.stringify({ aiCheckerClaim: true, sections: [] }))).toBe(true);
    expect(loopSessionMarksAiCheckerClaim(JSON.stringify({ sections: [] }))).toBe(false);
  });

  it("(3) first in-app Pau grade after ai_checker claim uses full scoring when nothing changed", () => {
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toMatch(
      /else if \(!force && pauGradeShouldFullRegradeAfterAiCheckerClaim\(latestSnapshot\)\) \{[\s\S]*scoreFull\(\)/,
    );
  });
});