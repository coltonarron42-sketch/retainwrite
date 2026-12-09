import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applySourceCheckTitlesToReadings,
  mergeSourceTextCacheWithResults,
} from "@/lib/intake/reading-source-check-sync";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";

const url = "https://pmc.ncbi.nlm.nih.gov/articles/PMC123/";

const entry = (cacheTitle: string): IntakeSourceCheckEntry => ({
  url,
  status: "readable_full",
  via: "pmc",
  charCount: 12_000,
  cacheTitle,
  checkedAt: new Date().toISOString(),
});

describe("reading title sync from intake source checks", () => {
  it("replaces rejected student labels with cacheTitle when a check exists", () => {
    const check = entry("Cadesky and Edwards on capital gains");
    const out = applySourceCheckTitlesToReadings(
      [{ title: "I read these sources:", url, origin: "manual" }],
      { [url]: check },
    );
    expect(out[0]?.title).toBe(check.cacheTitle);
  });

  it("drops rejected keys and stale aliases from source_text cache", () => {
    const check = entry("Cadesky and Edwards on capital gains");
    const cache = { v: 1, byUrl: { [url]: check } } as const;
    const result: IntakeSourceCheckResult = {
      entry: check,
      needsPdf: false,
      text: "Full article body here.".repeat(400),
    };
    const priorCache = {
      v: 1 as const,
      byUrl: {
        [url]: { ...check, cacheTitle: "pubmed.ncbi.nlm.nih.gov/PMC123" },
      },
    };
    const merged = mergeSourceTextCacheWithResults(
      {
        "I read these sources:": "old junk",
        "pubmed.ncbi.nlm.nih.gov/PMC123": "same body",
        [check.cacheTitle]: "keep until replaced",
      },
      [result],
      cache,
      priorCache,
    );
    expect(merged["I read these sources:"]).toBeUndefined();
    expect(merged["pubmed.ncbi.nlm.nih.gov/PMC123"]).toBeUndefined();
    expect(merged[check.cacheTitle]?.length).toBeGreaterThan(1000);
  });
});

describe("chat link path fills intake checks for upload buttons", () => {
  it("refetches list_checks after readings save and shows per-source uploads on new-paper coaching", () => {
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toContain("refetchIntakeSourceChecks");
    expect(confirm).toMatch(/persistReadingsList[\s\S]*refetchIntakeSourceChecks/);
    expect(confirm).toMatch(/mergeSourcesFromText[\s\S]*await persistReadingsList/);
    expect(confirm).toMatch(/IntakeSourcePdfUploads entries=\{intakeSourceChecks\}/);
    expect(confirm).toMatch(/finally[\s\S]*linkIn\(text\)[\s\S]*refetchIntakeSourceChecks/);
  });
});