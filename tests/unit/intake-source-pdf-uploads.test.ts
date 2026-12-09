import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { intakeSourceChecksNeedingPdf } from "@/lib/intake/source-check-copy";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";

const row = (status: IntakeSourceCheckEntry["status"]): IntakeSourceCheckEntry => ({
  status,
  url: "https://pubmed.ncbi.nlm.nih.gov/9/",
  via: "direct",
  charCount: 100,
  cacheTitle: "pubmed.ncbi.nlm.nih.gov/9",
  checkedAt: new Date().toISOString(),
});

describe("intake per-source PDF upload UI", () => {
  it("targets abstract_only and unreadable entries only", () => {
    const needs = intakeSourceChecksNeedingPdf([
      row("readable_full"),
      row("abstract_only"),
      row("unreadable"),
    ]);
    expect(needs.map((e) => e.status)).toEqual(["abstract_only", "unreadable"]);
  });

  it("generic sources upload and per-source PDF controls coexist", () => {
    const perSource = readFileSync("components/stages/stage1/intake-source-pdf-uploads.tsx", "utf8");
    expect(perSource).toContain("data-intake-source-check");
    expect(perSource).toContain('Upload PDF for "');
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toContain("IntakeSourcePdfUploads");
    expect(confirm).toMatch(/confirmLabel !== BEGIN_COACHING[\s\S]*IntakeSourcePdfUploads/);
    expect(confirm).toMatch(/ask === "sources"[\s\S]*data-generic-source-upload[\s\S]*Upload a source PDF/);
    expect(confirm).toContain("extractFileText");
    expect(confirm).toContain('action: "reading"');
    expect(confirm).not.toMatch(/ask === "sources"[\s\S]*data-intake-source-check/);
  });
});