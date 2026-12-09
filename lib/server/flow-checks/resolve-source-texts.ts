import "server-only";

import type { SavedReading } from "@/lib/flow-checks/formatting";
import {
  loadSourceTextsForReadings,
  mergeUploadedReadingBodies,
  readSourceTextCacheFromSaves,
  sourceTextCacheGrew,
  sourceTextMap,
  type SourceTextCache,
} from "@/lib/flow-checks/source-text";
import { PAPER_CONTEXT_FIELD, parseContext } from "@/lib/stage1/paper-context";

type SaveRow = { field_key?: string | null; draft_text?: string | null };

/** Saved readings + paper_context uploads + cached URL bodies for citation coaching. */
export async function resolveSourceTextsForCoaching(input: {
  paperId: string;
  readings: SavedReading[];
  saves: SaveRow[];
  fetchUrls?: boolean;
}): Promise<{ sourceTexts: Map<string, string>; cache: SourceTextCache; cacheGrew: boolean }> {
  const cache = readSourceTextCacheFromSaves(input.saves, input.paperId);
  const ctxRow = input.saves.find((row) => row.field_key === PAPER_CONTEXT_FIELD);
  const ctx = parseContext(ctxRow?.draft_text);
  const uploaded = (ctx.readings ?? []).map((r) => ({ title: r.title, text: r.text }));
  const beforeMerged = mergeUploadedReadingBodies({
    readings: input.readings,
    cache,
    uploaded,
  });
  let merged: SourceTextCache = beforeMerged;
  if (input.fetchUrls !== false) {
    merged = await loadSourceTextsForReadings({
      readings: input.readings,
      cache: merged,
      fetchTimeoutMs: 6_000,
    });
  }
  return {
    sourceTexts: sourceTextMap(merged, input.readings),
    cache: merged,
    cacheGrew: sourceTextCacheGrew(cache, merged),
  };
}