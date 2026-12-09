import { describe, expect, it, vi } from "vitest";
import { intakeSourceCheckCacheKey } from "@/lib/intake/source-check-types";
import { sourceTextCacheKey } from "@/lib/flow-checks/source-text";
import { mergeSourceTextCacheWithResults } from "@/lib/intake/reading-source-check-sync";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";
import { normalizeIntakeSourceUrl, sourceTextStorageKeyForUrl } from "@/lib/intake/source-text-storage";
import { loadSourceTextsForReadings } from "@/lib/flow-checks/source-text";
import { resolveSourceTextsForCoaching } from "@/lib/server/flow-checks/resolve-source-texts";
import { persistIntakeSourceCheckResults } from "@/lib/server/intake/persist-source-check";

vi.mock("server-only", () => ({}));

const PAPER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const USER_ID = "user-n152";

const NOPE_URL = "https://example.com/nope-404-xyz";
const HELSINKI_URL = "https://pubmed.ncbi.nlm.nih.gov/11387859/";
const HELSINKI_TITLE = "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki.";
const HELSINKI_TITLE_PLAIN = "The Ethical Use of Placebo Controls in Clinical Research: The Declaration of Helsinki";
const NOPE_TITLE = "example.com/nope-404-xyz";
const NOPE_UPLOAD = "Uploaded nope source PDF body with enough words for coaching attribution here.";
const HELSINKI_UPLOAD = "Uploaded Helsinki ethics PDF body with enough words for coaching attribution here.";

function uploadResult(url: string, title: string, text: string): IntakeSourceCheckResult {
  const norm = normalizeIntakeSourceUrl(url);
  return {
    entry: {
      url: norm,
      status: "readable_full",
      via: "upload",
      charCount: text.length,
      cacheTitle: title,
      checkedAt: new Date().toISOString(),
    },
    needsPdf: false,
    text,
  };
}

function abstractScrapeResult(url: string, title: string): IntakeSourceCheckResult {
  const norm = normalizeIntakeSourceUrl(url);
  const abstract = `Long abstract placeholder. ${"Ethics and placebo. ".repeat(120)}`;
  return {
    entry: {
      url: norm,
      status: "abstract_only",
      via: "direct",
      charCount: abstract.length,
      cacheTitle: title,
      checkedAt: new Date().toISOString(),
    },
    needsPdf: false,
    text: abstract,
  };
}

function assertUrlKeysSurvive(cache: Record<string, string> | null | undefined) {
  expect(cache?.[sourceTextStorageKeyForUrl(NOPE_URL)]).toBe(NOPE_UPLOAD);
  expect(cache?.[sourceTextStorageKeyForUrl(HELSINKI_URL)]).toBe(HELSINKI_UPLOAD);
  expect(cache?.[NOPE_TITLE]).toBe(NOPE_UPLOAD);
  expect(cache?.[HELSINKI_TITLE]).toBe(HELSINKI_UPLOAD);
  expect(cache?.[HELSINKI_TITLE_PLAIN]).toBe(HELSINKI_UPLOAD);
}

describe("QA n=152 url-keyed source_text sequence", () => {
  it("keeps url: keys and upload bodies through upload → save merge → resolve → formatting load", async () => {
    const autosaves = new Map<string, { field_key: string; draft_text: string }>();
    const upsert = async (rows: { field_key: string; draft_text: string } | { field_key: string; draft_text: string }[]) => {
      for (const row of Array.isArray(rows) ? rows : [rows]) {
        autosaves.set(row.field_key, row);
      }
      return { error: null };
    };
    const supabase = {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: async () => ({
            data: [...autosaves.values()].map((row) => ({ field_key: row.field_key, draft_text: row.draft_text })),
            error: null,
          }),
          maybeSingle: async () => {
            if (table === "assignments") {
              return {
                data: {
                  requirements: {
                    providedReadings: {
                      value: [
                        { title: NOPE_TITLE, url: NOPE_URL, origin: "manual" },
                        { title: HELSINKI_TITLE, url: HELSINKI_URL, origin: "manual" },
                      ],
                    },
                  },
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          update: () => chain,
          upsert,
        };
        return chain;
      },
    };

    const readings = [
      { title: NOPE_TITLE, url: NOPE_URL, origin: "manual" as const },
      { title: HELSINKI_TITLE, url: HELSINKI_URL, origin: "manual" as const },
    ];

    // 1) upload_pdf ×2 (persistIntakeSourceCheckResults)
    await persistIntakeSourceCheckResults(supabase as never, {
      paperId: PAPER_ID,
      userId: USER_ID,
      results: [uploadResult(NOPE_URL, NOPE_TITLE, NOPE_UPLOAD), uploadResult(HELSINKI_URL, HELSINKI_TITLE, HELSINKI_UPLOAD)],
    });
    let sourceText = JSON.parse(autosaves.get(sourceTextCacheKey(PAPER_ID))!.draft_text) as Record<string, string>;
    assertUrlKeysSurvive(sourceText);

    // 2) readings save follow-up: abstract scrape results for URLs that already have uploads
    const checkCache = JSON.parse(autosaves.get(intakeSourceCheckCacheKey(PAPER_ID))!.draft_text);
    sourceText = mergeSourceTextCacheWithResults(
      sourceText,
      [abstractScrapeResult(NOPE_URL, NOPE_TITLE), abstractScrapeResult(HELSINKI_URL, HELSINKI_TITLE)],
      checkCache,
      checkCache,
      readings,
    );
    assertUrlKeysSurvive(sourceText);
    await upsert({
      field_key: sourceTextCacheKey(PAPER_ID),
      draft_text: JSON.stringify(sourceText),
    });

    // 3) list_checks (read-only)
    const checksAfterList = JSON.parse(autosaves.get(intakeSourceCheckCacheKey(PAPER_ID))!.draft_text);
    expect(Object.keys(checksAfterList.byUrl ?? {}).length).toBeGreaterThanOrEqual(2);

    const longAbstract = `Fetched abstract. ${"Placebo ethics paragraph. ".repeat(100)}`;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(longAbstract, { status: 200, headers: { "content-type": "text/html" } })),
    );

    const saves = [...autosaves.values()].map((row) => ({ field_key: row.field_key, draft_text: row.draft_text }));
    const savedReadings = readings.map((r) => ({
      title: r.title.replace(/\s+/g, " ").trim(),
      url: r.url,
      notes: null,
    }));

    // 4) resolveSourceTextsForCoaching + formatting-style cache reload
    const resolved = await resolveSourceTextsForCoaching({
      paperId: PAPER_ID,
      readings: savedReadings,
      saves,
      fetchUrls: true,
    });
    assertUrlKeysSurvive(resolved.cache);
    expect(resolved.cache[HELSINKI_TITLE]?.length).toBeLessThan(500);
    expect(resolved.cache[HELSINKI_TITLE]).toBe(HELSINKI_UPLOAD);

    const loaded = await loadSourceTextsForReadings({
      readings: savedReadings,
      cache: resolved.cache,
      intakeChecksByUrl: checksAfterList.byUrl,
    });
    assertUrlKeysSurvive(loaded);
    expect(loaded[HELSINKI_TITLE]).toBe(HELSINKI_UPLOAD);

    vi.unstubAllGlobals();
  });
});