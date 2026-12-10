import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateAiCheckerEmailReportBody } from "@/lib/ai-checker/email-report-schema";
import { buildAiCheckerReportEmailHtml } from "@/lib/ai-checker/report-email-html";
import {
  computeWritingSignals,
  sentenceLengthsInDraftOrder,
} from "@/lib/ai-checker/writing-signals";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

const snapshot: PauGradeSnapshot = {
  v: 1,
  at: 1,
  totalPercent: 72,
  reasoning: "Solid start.",
  basis: "rubric",
  sections: [{ sectionKey: "intro", title: "Introduction", scorePercent: 70, note: "Clear.", meetsBar: true }],
};

describe("AI checker PR4 email + signals", () => {
  it("validates email server-side", () => {
    expect(
      validateAiCheckerEmailReportBody({
        email: "not-an-email",
        draftText: "x",
        snapshot,
        pdfBase64: "a".repeat(120),
      }).ok,
    ).toBe(false);
    const ok = validateAiCheckerEmailReportBody({
      email: "Student@School.edu",
      draftText: "Draft text here.",
      snapshot,
      pdfBase64: "a".repeat(120),
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.email).toBe("student@school.edu");
  });

  it("hides the email field when Resend env is unset", () => {
    const page = readFileSync("app/(marketing)/ai-checker/page.tsx", "utf8");
    expect(page).toContain("hasResendConfig");
    expect(page).toContain("emailReportEnabled");
    const emailUi = readFileSync("components/ai-checker/ai-checker-email-report.tsx", "utf8");
    expect(emailUi).toContain("if (!emailReportEnabled) return null");
  });

  it("email route does not persist draft or snapshot server-side", () => {
    const route = readFileSync("app/api/ai-checker/email-report/route.ts", "utf8");
    expect(route).not.toMatch(/createClient|createServiceRoleClient|\.from\(|\.insert\(/);
    expect(route).not.toContain("console.log");
    const resend = readFileSync("lib/email/resend-send.ts", "utf8");
    expect(resend).not.toMatch(/supabase/i);
    expect(resend).not.toMatch(/\.from\("(purchases|ai_checker)/);
  });

  it("computes sentence-length chart data in draft order", () => {
    const draft = "One two three four five. Six seven eight nine ten eleven twelve. End.";
    expect(sentenceLengthsInDraftOrder(draft)).toEqual([5, 7, 1]);
    const longDraft = Array.from({ length: 10 }, (_, i) => `Sentence number ${i + 1} has several words here.`).join(
      " ",
    );
    const report = computeWritingSignals(longDraft);
    expect(report.signals).toHaveLength(7);
    expect(report.signals.find((row) => row.id === "vocabulary")?.band).toBe("na");
    expect(report.sentenceLengths.length).toBeGreaterThanOrEqual(8);
  });

  it("email HTML includes writing signals, disclaimer, and coaching footer link", () => {
    const signals = computeWritingSignals(`${"word ".repeat(130)}. ${"alpha ".repeat(20)}.`);
    const html = buildAiCheckerReportEmailHtml({ snapshot, signals });
    expect(html).toContain("Writing signals");
    expect(html).toContain("Words per sentence");
    expect(html).toContain("Sentence order");
    expect(html).toContain("Want help making it better?");
    expect(html).toContain("/signup?next=%2Fai-checker%2Fclaim");
    expect(html).not.toMatch(/detect(?:ing)?\s+ai/i);
    expect(html).toContain("not proof");
  });
});