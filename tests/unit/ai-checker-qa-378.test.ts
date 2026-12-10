import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AI_CHECKER_CLAIM_PATH } from "@/lib/ai-checker/copy";
import { authPathWithNext, safeInternalPath } from "@/lib/auth/site-url";
import { claimRedirectFromAutosaves } from "@/lib/ai-checker/claim-redirect";
import { excerptForCheckerPaperTitle, paperTitleForClaim } from "@/lib/ai-checker/claim-paper-title";
import { emptyRequirements } from "@/lib/assignment/schema";
import { PAU_GRADE_CHECKER_GRADE_INTRO, PAU_GRADE_ESTIMATED_DISCLAIMER_CHECKER } from "@/lib/pau-grade/regrade-messages";

describe("AI checker QA #378", () => {
  it("P2: signup and login cross-links preserve a safe next param", () => {
    const signupForm = readFileSync("components/auth/signup-form.tsx", "utf8");
    const loginForm = readFileSync("components/auth/login-form.tsx", "utf8");
    expect(signupForm).toContain("authPathWithNext");
    expect(loginForm).toContain("authPathWithNext");
    expect(authPathWithNext("/login", AI_CHECKER_CLAIM_PATH)).toBe(
      `/login?next=${encodeURIComponent(AI_CHECKER_CLAIM_PATH)}`,
    );
    expect(authPathWithNext("/signup", AI_CHECKER_CLAIM_PATH)).toBe(
      `/signup?next=${encodeURIComponent(AI_CHECKER_CLAIM_PATH)}`,
    );
  });

  it("P2: rejects external next values for auth hops", () => {
    expect(safeInternalPath("//evil.com/phish", "/app")).toBe("/app");
    expect(safeInternalPath("https://evil.com", "/app")).toBe("/app");
    expect(authPathWithNext("/login", "//evil.com")).toBe("/login");
    expect(authPathWithNext("/signup", "\\evil")).toBe("/signup");
  });

  it("P3: claim reopen path when session pending is gone", () => {
    const client = readFileSync("components/ai-checker/ai-checker-claim-client.tsx", "utf8");
    expect(client).toContain("/api/ai-checker/claim/resume");
    expect(client).toContain("data-ai-checker-claim-resume");
    expect(client).toMatch(/Open your paper/);
  });

  it("P3: checker papers use rubric-you-graded copy in Pau grade chat", () => {
    const chat = readFileSync("components/stages/chat/pau-grade-in-chat.tsx", "utf8");
    expect(chat).toContain("PAU_GRADE_CHECKER_GRADE_INTRO");
    expect(chat).toContain("snapshotSource === \"ai_checker\"");
    expect(PAU_GRADE_CHECKER_GRADE_INTRO).toMatch(/rubric you graded against/i);
    expect(PAU_GRADE_ESTIMATED_DISCLAIMER_CHECKER).toMatch(/rubric you graded against/i);
    expect(PAU_GRADE_ESTIMATED_DISCLAIMER_CHECKER).not.toMatch(/assignment sheet/i);
  });

  it("P3: paper title prefers draft excerpt over Imported draft", () => {
    const requirements = emptyRequirements();
    const title = paperTitleForClaim(requirements, "", "Climate change hurts coastal cities every year.");
    expect(title).toMatch(/^Checker draft/);
    expect(title).not.toBe("Imported draft");
    expect(excerptForCheckerPaperTitle("One two three four five six seven eight nine.")).toBe(
      "One two three four five six seven eight…",
    );
  });

  it("resume redirect uses loop session sections", () => {
    const redirect = claimRedirectFromAutosaves("paper-uuid", [
      {
        field_key: "loop_session",
        draft_text: JSON.stringify({
          aiCheckerClaim: true,
          sections: [{ key: "intro", title: "Introduction", kind: "intro", status: "confirmed" }],
        }),
      },
      { field_key: "draft:intro", draft_text: "Intro sentence." },
    ]);
    expect(redirect).toBe("/app/papers/paper-uuid/draft?section=intro");
  });
});