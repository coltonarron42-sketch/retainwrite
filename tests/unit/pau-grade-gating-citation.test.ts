import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  flowChecksComplete,
  mayShowExistingPauGradeLink,
  shouldRecommendPauGrade,
} from "@/lib/flow-checks/complete";
import { completeFinalPass, emptyFlowProgress } from "@/lib/flow-checks/progress";
import { clientSafePauGradePayload } from "@/lib/pau-grade/client-view";
import { clientSafePauGradeSnapshot } from "@/lib/pau-grade/section-texts";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import {
  bibliographyFromReadings,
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

  it("passes citationAudit through client-safe grade payloads on GET", () => {
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 80,
      reasoning: "r",
      basis: "student_goals",
      sections: [],
      sectionTexts: { intro: "secret" },
      citationAudit: {
        status: "ok",
        notes: ["In-text citations and your references list match."],
        orphanedInText: [],
        uncitedBibliography: [],
        cannotCheckBibliography: [],
      },
    };
    const safe = clientSafePauGradeSnapshot(snapshot);
    expect(safe.citationAudit?.status).toBe("ok");
    expect(safe).not.toHaveProperty("sectionTexts");
    const payload = clientSafePauGradePayload({ ok: true, snapshot, historyCount: 1 });
    expect((payload.snapshot as PauGradeSnapshot).citationAudit?.notes.length).toBe(1);
  });
});

describe("Pau grade citation audit", () => {
  it("matches (Goleman, 2013) to a title-only saved reading with by Daniel Goleman", () => {
    const readings = [
      {
        title: "What Makes a Leader? by Daniel Goleman",
        notes: "Harvard Business Review, 2013.",
      },
    ];
    const bibliography = bibliographyFromReadings(readings);
    const audit = runCitationAudit({
      bodyTexts: ["Emotional skill matters (Goleman, 2013) for teams."],
      bibliography,
    });
    expect(audit.status).toBe("ok");
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.uncitedBibliography).toHaveLength(0);
  });

  it("detects narrative Goleman (2013) citations", () => {
    const readings = [{ title: "What Makes a Leader? by Daniel Goleman", notes: "2013" }];
    const bibliography = bibliographyFromReadings(readings);
    const cites = extractInTextCitations("Goleman (2013) argues that leaders need empathy.");
    expect(cites.some((c) => c.authorKey === "goleman" && c.year === "2013")).toBe(true);
    const audit = runCitationAudit({
      bodyTexts: ["Goleman (2013) argues that leaders need empathy."],
      bibliography,
    });
    expect(audit.orphanedInText).toHaveLength(0);
  });

  it("reports title-only readings without literal author as cannot-check, not mismatch", () => {
    const readings = [
      { title: "Servant Leadership and Community Engagement", notes: "" },
      { title: "Goleman (2014)", notes: "" },
    ];
    const bibliography = bibliographyFromReadings(readings);
    const audit = runCitationAudit({
      bodyTexts: ["A paragraph with no citations."],
      bibliography,
    });
    expect(audit.cannotCheckBibliography).toContain("Servant Leadership and Community Engagement");
    expect(audit.uncitedBibliography).not.toContain("Servant Leadership and Community Engagement");
    expect(audit.uncitedBibliography).toContain("Goleman (2014)");
  });

  it("flags a checkable author-year cite that does not match any reference", () => {
    const bibliography = bibliographyFromReadings([{ title: "Goleman (2014)", notes: "" }]);
    const audit = runCitationAudit({
      bodyTexts: ["Teams fail (Goleman, 2020) without trust."],
      bibliography,
    });
    expect(audit.status).toBe("issues");
    expect(audit.orphanedInText.join(" ")).toMatch(/Goleman, 2020/);
  });

  it("matches title-only bibliography when the citation literally contains the title", () => {
    const readings = [
      {
        title: "Servant Leadership and Community Engagement",
        notes: "2014",
      },
    ];
    const bibliography = bibliographyFromReadings(readings);
    const body =
      "Teams grow (Servant Leadership and Community Engagement, 2014) when leaders listen.";
    const audit = runCitationAudit({ bodyTexts: [body], bibliography });
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.uncitedBibliography).toHaveLength(0);
  });

  it("reports nothing to check when there are no readings and no cites", () => {
    const audit = runCitationAudit({ bodyTexts: ["Plain body."], bibliography: [] });
    expect(audit.status).toBe("nothing_to_check");
    expect(audit.notes[0]).toMatch(/no saved readings/i);
  });

  it("uses a single rebuild path in citationAuditCorpusForGrade", () => {
    const src = readFileSync("lib/server/pau-grade/citation-audit-source.ts", "utf8");
    expect(src).toContain("buildFormattingForPortal");
    expect(src).not.toContain("formattingConfirmed");
    expect(src).not.toContain("buildFlowFormattingResult");
  });

  it("flags (Smith, 2020) as orphaned when the only saved reading is by Goleman", () => {
    const bibliography = bibliographyFromReadings([
      { title: "What Makes a Leader? by Daniel Goleman", notes: "2013" },
    ]);
    const audit = runCitationAudit({
      bodyTexts: ["Teams change fast (Smith, 2020)."],
      bibliography,
    });
    expect(audit.orphanedInText.join(" ")).toMatch(/Smith, 2020/);
  });

  it("flags in-text citations as orphaned when there are no saved readings", () => {
    const audit = runCitationAudit({
      bodyTexts: ["A claim (Jones, 2019) needs a source."],
      bibliography: [],
    });
    expect(audit.status).toBe("issues");
    expect(audit.orphanedInText.join(" ")).toMatch(/Jones, 2019/);
  });

  it("flags an author-known reference as uncited when the paper has no citations", () => {
    const bibliography = bibliographyFromReadings([{ title: "Goleman (2014)", notes: "" }]);
    const audit = runCitationAudit({
      bodyTexts: ["No parenthetical citations here."],
      bibliography,
    });
    expect(audit.uncitedBibliography).toContain("Goleman (2014)");
    expect(audit.orphanedInText).toHaveLength(0);
  });

  it("does not flag (Goleman, 2013) as orphaned when only a title-only reading without author exists", () => {
    const bibliography = bibliographyFromReadings([
      { title: "Servant Leadership and Community Engagement", notes: "2013" },
    ]);
    const audit = runCitationAudit({
      bodyTexts: ["Leaders listen (Goleman, 2013) to teams."],
      bibliography,
    });
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.cannotCheckBibliography).toContain("Servant Leadership and Community Engagement");
  });

  it("ignores bare years and common narrative false positives", () => {
    const body = "We met in the spring (2013) and published (2014) later.";
    const cites = extractInTextCitations(body);
    expect(cites).toHaveLength(0);
  });

  it("records Goleman match for uncited even when a title-only reading makes the cite not decidable as orphan", () => {
    const bibliography = bibliographyFromReadings([
      { title: "What Makes a Leader? by Daniel Goleman", notes: "2013" },
      { title: "Servant Leadership and Community Engagement", notes: "" },
    ]);
    const audit = runCitationAudit({
      bodyTexts: ["Empathy matters (Goleman, 2013) for change."],
      bibliography,
    });
    expect(audit.orphanedInText).toHaveLength(0);
    expect(audit.uncitedBibliography).not.toContain("What Makes a Leader? by Daniel Goleman");
    expect(audit.cannotCheckBibliography).toContain("Servant Leadership and Community Engagement");
  });
});