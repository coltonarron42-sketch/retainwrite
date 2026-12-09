import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  flowChecksComplete,
  mayShowExistingPauGradeLink,
  shouldRecommendPauGrade,
} from "@/lib/flow-checks/complete";
import { completeFinalPass, emptyFlowProgress } from "@/lib/flow-checks/progress";
import {
  bibliographyMatchKeys,
  extractInTextCitations,
  runCitationAudit,
} from "@/lib/pau-grade/citation-audit";

describe("Pau grade gating (#259)", () => {
  it("treats flow checks as complete only after finalPassDone", () => {
    expect(flowChecksComplete(emptyFlowProgress())).toBe(false);
    expect(shouldRecommendPauGrade(emptyFlowProgress())).toBe(false);
    const done = completeFinalPass(emptyFlowProgress());
    expect(flowChecksComplete(done)).toBe(true);
    expect(shouldRecommendPauGrade(done)).toBe(true);
  });

  it("allows View grade only when a snapshot already exists", () => {
    expect(mayShowExistingPauGradeLink(false)).toBe(false);
    expect(mayShowExistingPauGradeLink(true)).toBe(true);
  });

  it("removes the legacy flow-checks grade advance action", () => {
    const advance = readFileSync("app/api/papers/[paperId]/flow-checks/advance/route.ts", "utf8");
    expect(advance).not.toMatch(/action === "grade"/);
    expect(advance).not.toContain('"grade"');
    const ui = readFileSync("components/stages/flow-checks/flow-checks-stage.tsx", "utf8");
    expect(ui).toContain("data-flow-pau-grade-link");
    expect(ui).toContain("data-flow-formatting-footer");
    expect(ui).not.toMatch(/advance\("grade"\)/);
  });
});

describe("Pau grade citation audit", () => {
  const bibliography = [
    {
      readingTitle: "Servant Leadership and Community Engagement",
      line: "Servant Leadership and Community Engagement. (2014).",
      needsDetails: true,
    },
    {
      readingTitle: "Goleman (2014)",
      line: "Goleman (2014).",
      needsDetails: false,
    },
  ];

  it("flags in-text cites missing from the bibliography", () => {
    const body = "Leadership matters (Unknown, 2020).";
    const audit = runCitationAudit({ bodyTexts: [body], bibliography });
    expect(audit.status).toBe("issues");
    expect(audit.orphanedInText).toContain("(Unknown, 2020)");
  });

  it("flags bibliography entries without in-text cites", () => {
    const audit = runCitationAudit({
      bodyTexts: ["A paragraph with no citations."],
      bibliography,
    });
    expect(audit.uncitedBibliography).toContain("Servant Leadership and Community Engagement");
    expect(audit.uncitedBibliography).toContain("Goleman (2014)");
  });

  it("passes when author-year pairs match", () => {
    const audit = runCitationAudit({
      bodyTexts: ["Teams improve when leaders listen (Goleman, 2014)."],
      bibliography: [
        {
          readingTitle: "Goleman (2014)",
          line: "Goleman (2014).",
          needsDetails: false,
        },
      ],
    });
    expect(audit.status).toBe("ok");
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.uncitedBibliography).toHaveLength(0);
  });

  it("matches title-only bibliography lines by shared title words and year", () => {
    const body =
      "Teams grow (Servant Leadership and Community Engagement, 2014) when leaders listen.";
    expect(extractInTextCitations(body).length).toBe(1);
    const audit = runCitationAudit({
      bodyTexts: [body],
      bibliography: [bibliography[0]!],
    });
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.uncitedBibliography).toHaveLength(0);
  });

  it("reports nothing to check when there are no readings and no cites", () => {
    const audit = runCitationAudit({ bodyTexts: ["Plain body."], bibliography: [] });
    expect(audit.status).toBe("nothing_to_check");
    expect(audit.notes[0]).toMatch(/no saved readings/i);
  });
});