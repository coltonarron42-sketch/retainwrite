import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import Stripe from "stripe";
import {
  CHECKOUT_UNAVAILABLE_MESSAGE,
  checkoutErrorForClient,
  sanitizeCheckoutErrorFromApi,
} from "@/lib/billing/checkout-client-error";
import { AI_CHECKER_MAX_CHARS } from "@/lib/ai-checker/limits";
import { validateAiCheckerEmailReportBody } from "@/lib/ai-checker/email-report-schema";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import { buildCriterionAssessment } from "@/lib/pau-grade/criterion-assessment";
import { mechanicsNoteFromDraftTexts } from "@/lib/pau-grade/mechanics-draft-note";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

const snapshot: PauGradeSnapshot = {
  v: 1,
  at: 1,
  totalPercent: 72,
  reasoning: "ok",
  basis: "rubric",
  sections: [],
};

describe("AI checker checkout error copy + P3s (#365, #363)", () => {
  it("#365 maps Stripe errors to friendly checkout copy", () => {
    const log = vi.fn();
    const real = new Stripe.errors.StripeInvalidRequestError({
      message: "[req_abc] Invalid line_items[0]: the product tax code is missing.",
    });
    expect(checkoutErrorForClient(real, log)).toBe(CHECKOUT_UNAVAILABLE_MESSAGE);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("product tax code"));
    expect(sanitizeCheckoutErrorFromApi(real.message)).toBe(CHECKOUT_UNAVAILABLE_MESSAGE);
    expect(readFileSync("components/billing/checkout-options.tsx", "utf8")).toContain(
      "sanitizeCheckoutErrorFromApi",
    );
  });

  it("Mechanics cites only whole sentences with a real issue", () => {
    const clean = mechanicsNoteFromDraftTexts(
      {
        intro: "Schools should start later because teens need more sleep every night.",
      },
      { scorePercent: 90 },
    );
    expect(clean).toBe("Mechanics read clean on what you wrote.");
    expect(clean).not.toContain('"');
    const flagged = mechanicsNoteFromDraftTexts({
      intro: "Schools should start later because  teens need sleep.",
    });
    expect(flagged).toMatch(/extra spacing/);
    expect(flagged).toMatch(/"Schools should start later because  teens need sleep\."/);
    expect(flagged).not.toContain("…");
  });

  it("What works cites the strongest linked section from grade data", () => {
    const { criteria } = buildCriterionAssessment({
      requirements: emptyRequirements(),
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body 1", status: "confirmed" },
      ],
      sectionResults: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 88, note: "Clear thesis.", meetsBar: true },
        { sectionKey: "body1", title: "Body 1", scorePercent: 62, note: "Thin evidence.", meetsBar: false },
      ],
      openSectionTitles: [],
      drafts: { intro: "Thesis.", body1: "Evidence." },
    });
    // #490: with no detailed rubric the grade uses the general writing criteria.
    const thesis = criteria.find((row) => row.name === "Thesis");
    expect(thesis?.works).toContain("Introduction (88%)");
    expect(thesis?.works).toContain("Clear thesis.");
  });

  it("email-report draftText is capped at 30,000 characters", () => {
    const tooLong = "a".repeat(AI_CHECKER_MAX_CHARS + 1);
    expect(
      validateAiCheckerEmailReportBody({
        email: "a@b.co",
        draftText: tooLong,
        snapshot,
        pdfBase64: "a".repeat(120),
      }).ok,
    ).toBe(false);
    expect(
      validateAiCheckerEmailReportBody({
        email: "a@b.co",
        draftText: "a".repeat(AI_CHECKER_MAX_CHARS),
        snapshot,
        pdfBase64: "a".repeat(120),
      }).ok,
    ).toBe(true);
  });
});