import "server-only";

import {
  readSourceTextCacheFromSaves,
  sourceTextCacheKey,
  type SourceTextCache,
} from "@/lib/flow-checks/source-text";
import type { IntakeSourceCheckCache, IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import { intakeSourceCheckCacheKey, normalizeIntakeSourceCheckCache } from "@/lib/intake/source-check-types";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

function mergeSourceTextFromResults(
  prior: SourceTextCache | null,
  results: IntakeSourceCheckResult[],
): SourceTextCache {
  const next: SourceTextCache = { ...(prior ?? {}) };
  for (const row of results) {
    if (row.entry.status !== "readable_full" || !row.text?.trim()) continue;
    next[row.entry.cacheTitle] = row.text.replace(/\s+/g, " ").trim().slice(0, 120_000);
  }
  return next;
}

function mergeCheckCache(prior: IntakeSourceCheckCache | null, entries: IntakeSourceCheckEntry[]): IntakeSourceCheckCache {
  const byUrl = { ...(prior?.byUrl ?? {}) };
  for (const entry of entries) byUrl[entry.url] = entry;
  return { v: 1, byUrl };
}

export async function loadIntakeSourcePersistState(
  supabase: Supabase,
  paperId: string,
  userId: string,
): Promise<{ checks: IntakeSourceCheckCache | null; sourceText: SourceTextCache | null }> {
  const keys = [intakeSourceCheckCacheKey(paperId), sourceTextCacheKey(paperId)];
  const { data } = await supabase
    .from("paper_autosaves")
    .select("field_key,draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .in("field_key", keys);
  const saves = data ?? [];
  const checkRow = saves.find((r) => r.field_key === intakeSourceCheckCacheKey(paperId))?.draft_text;
  let checks: IntakeSourceCheckCache | null = null;
  if (checkRow) {
    try {
      checks = normalizeIntakeSourceCheckCache(JSON.parse(checkRow));
    } catch {
      checks = null;
    }
  }
  return {
    checks,
    sourceText: readSourceTextCacheFromSaves(saves, paperId),
  };
}

export async function persistIntakeSourceCheckResults(
  supabase: Supabase,
  input: { paperId: string; userId: string; results: IntakeSourceCheckResult[] },
): Promise<void> {
  const prior = await loadIntakeSourcePersistState(supabase, input.paperId, input.userId);
  const checkCache = mergeCheckCache(prior.checks, input.results.map((r) => r.entry));
  const sourceText = mergeSourceTextFromResults(prior.sourceText, input.results);
  const now = new Date().toISOString();
  await supabase.from("paper_autosaves").upsert(
    [
      {
        paper_id: input.paperId,
        user_id: input.userId,
        field_key: intakeSourceCheckCacheKey(input.paperId),
        draft_text: JSON.stringify(checkCache),
        submitted: true,
        updated_at: now,
      },
      {
        paper_id: input.paperId,
        user_id: input.userId,
        field_key: sourceTextCacheKey(input.paperId),
        draft_text: JSON.stringify(sourceText),
        submitted: true,
        updated_at: now,
      },
    ],
    { onConflict: "paper_id,field_key" },
  );
}