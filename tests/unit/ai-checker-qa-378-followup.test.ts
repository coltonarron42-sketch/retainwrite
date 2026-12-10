import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AI_CHECKER_CLAIM_PATH } from "@/lib/ai-checker/copy";
import { headerAuthHref, safeAuthNextFromQuery } from "@/lib/auth/site-url";

describe("AI checker QA #378 follow-up", () => {
  it("site header auth links preserve a safe next query", () => {
    const header = readFileSync("components/marketing/site-header.tsx", "utf8");
    const shell = readFileSync("components/auth/auth-shell.tsx", "utf8");
    const loginPage = readFileSync("app/login/page.tsx", "utf8");
    expect(header).toContain("headerAuthHref");
    expect(shell).toContain("authNext");
    expect(loginPage).toContain("safeAuthNextFromQuery");
    expect(headerAuthHref("/signup", AI_CHECKER_CLAIM_PATH)).toBe(
      `/signup?next=${encodeURIComponent(AI_CHECKER_CLAIM_PATH)}`,
    );
    expect(safeAuthNextFromQuery(undefined)).toBeUndefined();
  });

  it("claim reopen falls back to server recent checker paper", () => {
    const client = readFileSync("components/ai-checker/ai-checker-claim-client.tsx", "utf8");
    expect(client).toContain("/api/ai-checker/claim/recent");
    expect(client).toContain("data-ai-checker-claim-new-check");
    expect(readFileSync("app/api/ai-checker/claim/recent/route.ts", "utf8")).toContain(
      "latestAiCheckerClaimRedirectForUser",
    );
  });
});