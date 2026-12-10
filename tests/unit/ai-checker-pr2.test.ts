import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { unzipSync } from "fflate";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => false,
}));
import { AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE } from "@/lib/ai-checker/copy";
import {
  aiCheckerGradeRateLimited,
  hashAiCheckerClientIp,
  recordAiCheckerGradeAttempt,
  resetAiCheckerGradeRateLimitsForTests,
} from "@/lib/ai-checker/rate-limit";
import { splitAiCheckerDraft } from "@/lib/ai-checker/split-draft";
import { extractHandGradedPdfText } from "@/lib/pau-grade/hand-graded-pdf-text";
import { PAU_GRADE_UNDETAILED_RUBRIC_NOTE } from "@/lib/pau-grade/regrade-messages";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import {
  SAMPLE_BODY,
  SAMPLE_CONCLUSION,
  SAMPLE_INTRO,
} from "../fixtures/pau-grade-hand-graded/sample-paper-copy";
import { AI_CHECKER_MIN_WORDS } from "@/lib/ai-checker/limits";

const sampleDraft = [
  "Introduction",
  "",
  SAMPLE_INTRO,
  "",
  "Body",
  "",
  SAMPLE_BODY,
  "",
  "Conclusion",
  "",
  SAMPLE_CONCLUSION,
].join("\n");

const rubricDetailed = `Rubric:
Thesis (40 points): Clear claim and context
Evidence (60 points): Uses course sources and reasoning`;

const minimalDraft = `${"word ".repeat(AI_CHECKER_MIN_WORDS)}`.trim();

function mockSnapshot(): PauGradeSnapshot {
  return {
    v: 1,
    at: Date.now(),
    totalPercent: 82,
    reasoning: "The draft argues clearly and supports the main claim with evidence.",
    basis: "rubric",
    gradeSource: "model",
    sections: [
      {
        sectionKey: "intro",
        title: "Introduction",
        scorePercent: 80,
        note: "Clear thesis and context.",
        meetsBar: true,
      },
      {
        sectionKey: "body1",
        title: "Body",
        scorePercent: 85,
        note: "Strong evidence.",
        meetsBar: true,
      },
      {
        sectionKey: "end",
        title: "Conclusion",
        scorePercent: 78,
        note: "Solid closure.",
        meetsBar: true,
      },
    ],
    criteria: [
      {
        name: "Thesis",
        weight: 40,
        scorePercent: 80,
        works: "Claim is clear.",
        missing: "Sharpen the hook.",
        where: "Introduction",
        why: "Reader sees the position early.",
        sectionKeys: ["intro"],
      },
      {
        name: "Evidence",
        weight: 60,
        scorePercent: 85,
        works: "Study details are present.",
        missing: "Add one more example.",
        where: "Body",
        why: "Shows depth.",
        sectionKeys: ["body1"],
      },
    ],
  };
}

beforeAll(async () => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"),
  ).href;
});

afterEach(() => {
  resetAiCheckerGradeRateLimitsForTests();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("AI checker PR2 draft sections", () => {
  it("splits on headings when present", () => {
    const split = splitAiCheckerDraft(sampleDraft);
    expect(split.sections.map((s) => s.title)).toEqual(["Introduction", "Body", "Conclusion"]);
    expect(split.drafts.intro).toContain("Schools across the country");
  });

  it("falls back to intro / body / conclusion by paragraph position", () => {
    const paras = ["Alpha intro claim here.", "Middle body evidence grows.", "Final closing thought."];
    const split = splitAiCheckerDraft(paras.join("\n\n"));
    expect(split.sections.length).toBe(3);
    expect(split.sections[0]!.title).toBe("Introduction");
    expect(split.sections[2]!.title).toBe("Conclusion");
  });
});

describe("AI checker PR2 anonymous grade", () => {
  it("grades via runPauGrade and returns in-app snapshot shape", async () => {
    const runPauGrade = vi.fn(async () => mockSnapshot());
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const result = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: rubricDetailed,
      runGrade: runPauGrade,
    });
    expect(runPauGrade).toHaveBeenCalledTimes(1);
    expect(result.snapshot.criteria?.length).toBeGreaterThan(0);
    expect(result.snapshot.totalPercent).toBeGreaterThan(0);
    expect(result.snapshot.sections.length).toBeGreaterThan(0);
    expect(result.snapshot.reasoning.length).toBeGreaterThan(10);
    expect(result.pdfBase64.length).toBeGreaterThan(100);
    expect(result.docxBase64.length).toBeGreaterThan(100);
  });

  it("builds PDF and Word with the estimated-not-official disclaimer", async () => {
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const result = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: rubricDetailed,
      runGrade: async () => mockSnapshot(),
    });
    const pdfBytes = Uint8Array.from(Buffer.from(result.pdfBase64, "base64"));
    const pdfText = await extractHandGradedPdfText(pdfBytes);
    expect(pdfText).toMatch(/estimated grade, not official/i);

    const docxBytes = unzipSync(Buffer.from(result.docxBase64, "base64"));
    const docXml = new TextDecoder().decode(docxBytes["word/document.xml"] ?? new Uint8Array());
    expect(docXml).toMatch(/Estimated grade, not official/i);
  });

  it("labels empty-rubric grades and thin-rubric basis notes", async () => {
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const empty = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: "",
      runGrade: async () => mockSnapshot(),
    });
    expect(empty.rubricGradeNotice).toBe(AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE);

    const thin = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: "Grade on overall quality.",
      runGrade: async () => mockSnapshot(),
    });
    expect(thin.rubricGradeNotice).toBe(AI_CHECKER_GRADED_WITHOUT_RUBRIC_NOTE);
    expect(thin.snapshot.basisScoringNote).toBe(PAU_GRADE_UNDETAILED_RUBRIC_NOTE);
  });

  it("falls back to heuristic grading when the model path fails", async () => {
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const { runPauGrade } = await import("@/lib/server/pau-grade/run-grade");
    const result = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: rubricDetailed,
      runGrade: runPauGrade,
      runGradeOptions: { gradeWithModelFn: async () => null },
    });
    expect(result.snapshot.gradeSource).toBe("heuristic");
    expect(result.snapshot.totalPercent).toBeGreaterThan(0);
    expect(result.snapshot.reasoning.length).toBeGreaterThan(5);
  });

  it("does not rewrite full student sentences in section notes", async () => {
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const { runPauGrade } = await import("@/lib/server/pau-grade/run-grade");
    const result = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: rubricDetailed,
      runGrade: runPauGrade,
      runGradeOptions: { gradeWithModelFn: async () => null },
    });
    const sentences = sampleDraft.match(/[^.!?]+[.!?]+/g) ?? [];
    for (const section of result.snapshot.sections) {
      for (const sentence of sentences) {
        const trimmed = sentence.replace(/\s+/g, " ").trim();
        if (trimmed.length > 45) {
          expect(section.note.replace(/\s+/g, " ").trim()).not.toBe(trimmed);
        }
      }
    }
  });

  it("does not invent parenthetical citations in section notes", async () => {
    const draftWithoutCites = `Introduction\n\n${"Students need sleep to learn well in morning classes. ".repeat(8)}\n\nBody\n\n${"Districts that moved start times saw fewer tardies each term. ".repeat(8)}\n\nConclusion\n\n${"A later bell is worth piloting for one school year. ".repeat(4)}`;
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const result = await gradeAiCheckerDraft({
      draftText: draftWithoutCites,
      rubricText: "",
      runGrade: async () => mockSnapshot(),
    });
    const citePattern = /\([A-Z][a-zA-Z]+,\s*(19|20)\d{2}\)/;
    const noteBlob = result.snapshot.sections.map((row) => row.note).join(" ");
    expect(noteBlob).not.toMatch(citePattern);
  });
});

describe("AI checker PR2 grade route", () => {
  it("grades a full draft end-to-end without mocks", async () => {
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const result = await gradeAiCheckerDraft({
      draftText: sampleDraft,
      rubricText: rubricDetailed,
    });
    expect(result.snapshot.totalPercent).toBeGreaterThan(0);
    expect(() => JSON.stringify(result)).not.toThrow();
    const { NextResponse } = await import("next/server");
    expect(await NextResponse.json(result).status).toBe(200);
  });

  it("POST returns 200 for anonymous clients with a valid draft", async () => {
    const { POST } = await import("@/app/api/ai-checker/grade/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/grade", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.15" },
        body: JSON.stringify({ draftText: minimalDraft, rubricText: rubricDetailed }),
      }),
    );
    const body = (await res.json()) as { snapshot?: PauGradeSnapshot; error?: string };
    expect(res.status, body.error ?? "").toBe(200);
    expect(body.snapshot?.criteria?.length).toBeGreaterThan(0);
  });

  it("wires runPauGrade through gradeAiCheckerDraft for anonymous requests", () => {
    const routeSource = readFileSync("app/api/ai-checker/grade/route.ts", "utf8");
    expect(routeSource).toContain("gradeAiCheckerDraft");
    expect(routeSource).toContain("runPauGrade");
    expect(routeSource).not.toContain("ensureUserPaper");
    expect(routeSource).not.toContain("paper_autosaves");
    expect(readFileSync("lib/server/ai-checker/grade-draft.ts", "utf8")).toContain("runPauGrade");
  });

  it("enforces PR1 limits server-side", async () => {
    const { POST } = await import("@/app/api/ai-checker/grade/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/grade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftText: "too short", rubricText: "" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 429 over the per-IP cap without grading", async () => {
    vi.stubEnv("AI_CHECKER_GRADE_MAX_PER_WINDOW", "1");
    const { POST } = await import("@/app/api/ai-checker/grade/route");
    const ip = "203.0.113.44";
    const hash = hashAiCheckerClientIp(ip);
    expect(aiCheckerGradeRateLimited(hash)).toBe(false);
    recordAiCheckerGradeAttempt(hash);
    expect(aiCheckerGradeRateLimited(hash)).toBe(true);

    const res = await POST(
      new Request("http://localhost/api/ai-checker/grade", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
        body: JSON.stringify({ draftText: minimalDraft, rubricText: rubricDetailed }),
      }),
    );
    expect(res.status).toBe(429);
  });

  it("never logs canary draft text during grading", async () => {
    const canary = "CANARY_AI_CHECKER_DRAFT_7f3a9c2e_no_logs";
    const logSpy = vi.spyOn(console, "log");
    const infoSpy = vi.spyOn(console, "info");
    const warnSpy = vi.spyOn(console, "warn");
    const { gradeAiCheckerDraft } = await import("@/lib/server/ai-checker/grade-draft");
    const draft = `${canary}\n\n${sampleDraft}`;
    await gradeAiCheckerDraft({
      draftText: draft,
      rubricText: rubricDetailed,
      runGrade: async () => mockSnapshot(),
    });
    const blob = JSON.stringify([...logSpy.mock.calls, ...infoSpy.mock.calls, ...warnSpy.mock.calls]);
    expect(blob).not.toContain(canary);
    const roots = ["app/api/ai-checker/grade/route.ts", "lib/server/ai-checker/grade-draft.ts"];
    for (const file of roots) {
      expect(readFileSync(file, "utf8")).not.toMatch(/console\.(log|debug)\([^)]*draft/i);
    }
  });

  it("does not touch papers, autosaves, assignments, stage_progress, or free_paper_used", () => {
    const roots = [
      "app/api/ai-checker/grade/route.ts",
      "lib/server/ai-checker/grade-draft.ts",
      "lib/server/ai-checker/build-deliverable.ts",
    ];
    for (const file of roots) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/\bfrom\(["']@\/lib\/supabase/);
      expect(text).not.toContain("ensureUserPaper");
      expect(text).not.toContain("free_paper_used");
      expect(text).not.toContain("paper_autosaves");
      expect(text).not.toContain("stage_progress");
      expect(text).not.toMatch(/\.from\(["']papers["']\)/);
      expect(text).not.toMatch(/\.from\(["']assignments["']\)/);
    }
  });
});