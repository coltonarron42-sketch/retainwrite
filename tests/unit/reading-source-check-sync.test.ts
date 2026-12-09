import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applySourceCheckTitlesToReadings,
  mergeIntakeSourceCheckByUrl,
  mergeSourceTextCacheWithResults,
} from "@/lib/intake/reading-source-check-sync";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";
import { sourceTextStorageKeyForUrl } from "@/lib/intake/source-text-storage";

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
    const storageKey = sourceTextStorageKeyForUrl(url);
    expect(merged[storageKey]?.length).toBeGreaterThan(1000);
    expect(merged[check.cacheTitle]).toBeUndefined();
  });

  it("replaces the reading title key with upload text over a prior abstract", () => {
    const title = "The Ethical Use of Placebo Controls in Clinical Research";
    const upload: IntakeSourceCheckResult = {
      entry: {
        url,
        status: "readable_full",
        via: "upload",
        charCount: 120,
        cacheTitle: "Ethical Use of Placebo Controls",
        checkedAt: new Date().toISOString(),
      },
      needsPdf: false,
      text: "Student-uploaded PDF body for this source only.",
    };
    const merged = mergeSourceTextCacheWithResults(
      { [title]: "Long abstract text ".repeat(120) },
      [upload],
      { v: 1, byUrl: { [url]: upload.entry } },
      null,
      [{ title, url, origin: "manual" }],
    );
    expect(merged[sourceTextStorageKeyForUrl(url)]).toMatch(/Student-uploaded PDF/);
    expect(merged[title]).toMatch(/Student-uploaded PDF/);
    expect(merged[title]?.length).toBeLessThan(200);
  });

  it("preserves prior url: keys when a later merge only has abstract_only scrape rows", () => {
    const upload: IntakeSourceCheckResult = {
      entry: {
        url,
        status: "readable_full",
        via: "upload",
        charCount: 90,
        cacheTitle: "Ethical Use of Placebo Controls",
        checkedAt: new Date().toISOString(),
      },
      needsPdf: false,
      text: "Short uploaded extract for this link only.".repeat(2),
    };
    const priorKey = sourceTextStorageKeyForUrl(url);
    const prior = { [priorKey]: "Short uploaded extract for this link only.".repeat(2), ExampleTitle: "same" };
    const scrape: IntakeSourceCheckResult = {
      entry: {
        url,
        status: "abstract_only",
        via: "direct",
        charCount: 4000,
        cacheTitle: "Ethical Use of Placebo Controls",
        checkedAt: new Date().toISOString(),
      },
      needsPdf: false,
      text: "Long abstract ".repeat(200),
    };
    const merged = mergeSourceTextCacheWithResults(
      prior,
      [scrape],
      { v: 1, byUrl: { [url]: upload.entry } },
      { v: 1, byUrl: { [url]: upload.entry } },
    );
    expect(merged[priorKey]).toMatch(/Short uploaded extract/);
  });

  it("stores short student uploads under the source URL key", () => {
    const upload: IntakeSourceCheckResult = {
      entry: {
        url,
        status: "readable_full",
        via: "upload",
        charCount: 90,
        cacheTitle: "Wrong guessed title",
        checkedAt: new Date().toISOString(),
      },
      needsPdf: false,
      text: "Short uploaded extract for this link only.".repeat(2),
    };
    const merged = mergeSourceTextCacheWithResults(
      { "Are Placebo-Controlled Studies Ethical": "long cadesky text" },
      [upload],
      { v: 1, byUrl: { [url]: upload.entry } },
      null,
    );
    const key = sourceTextStorageKeyForUrl(url);
    expect(merged[key]?.length).toBeGreaterThan(10);
    expect(merged["Wrong guessed title"]).toMatch(/Short uploaded extract/);
    expect(merged["Are Placebo-Controlled Studies Ethical"]).toBe("long cadesky text");
  });
});

describe("intake source check merge preserves upload", () => {
  it("keeps readable_full upload when a later save would scrape abstract_only", () => {
    const uploaded = entry("Article title");
    uploaded.via = "upload";
    const scraped = { ...entry("pubmed abstract page"), status: "abstract_only" as const, via: "direct" as const };
    const merged = mergeIntakeSourceCheckByUrl({ [url]: uploaded }, { [url]: scraped });
    expect(merged[url]?.status).toBe("readable_full");
    expect(merged[url]?.via).toBe("upload");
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