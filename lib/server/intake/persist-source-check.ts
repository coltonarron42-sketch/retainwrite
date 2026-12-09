import "server-only";

import { sourceTextCacheKey, type SourceTextCache } from "@/lib/flow-checks/source-text";
import {
  applySourceCheckTitlesToReadings,
  mergeSourceTextCacheWithResults,
  pickStrongerIntakeSourceCheckEntry,
} from "@/lib/intake/reading-source-check-sync";
import type { ProvidedReading } from "@/lib/assignment/schema";
import type { IntakeSourceCheckCache, IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";
import { normalizeIntakeSourceUrl } from "@/lib/intake/source-text-storage";
import { dedupeProvidedReadings } from "@/lib/stage1/reading-merge";
import { intakeSourceCheckCacheKey, normalizeIntakeSourceCheckCache } from "@/lib/intake/source-check-types";
import type { IntakeSourceCheckResult } from "@/lib/intake/source-check";
import type { createClient } from "@/lib/supabase/server";
import { readSourceTextCacheFromSaves } from "@/lib/flow-checks/source-text";

type Supabase = Awaited<ReturnType<typeof createClient>>;

function mergeCheckCache(prior: IntakeSourceCheckCache | null, entries: IntakeSourceCheckEntry[]): IntakeSourceCheckCache {
  const byUrl = { ...(prior?.byUrl ?? {}) };
  for (const entry of entries) {
    const url = normalizeIntakeSourceUrl(entry.url);
    byUrl[url] = pickStrongerIntakeSourceCheckEntry(byUrl[url], entry);
  }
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

async function syncAssignmentReadingTitlesFromChecks(
  supabase: Supabase,
  paperId: string,
  userId: string,
  checkCache: IntakeSourceCheckCache,
): Promise<void> {
  const { data: row } = await supabase
    .from("assignments")
    .select("requirements")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!row?.requirements || typeof row.requirements !== "object") return;
  const requirements = row.requirements as Record<string, unknown>;
  const field = requirements.providedReadings as { value?: ProvidedReading[] } | undefined;
  const readings = field?.value ?? [];
  if (!readings.length) return;
  const cleaned = dedupeProvidedReadings(applySourceCheckTitlesToReadings(readings, checkCache.byUrl));
  if (JSON.stringify(cleaned) === JSON.stringify(readings)) return;
  const nextField = { ...(field ?? {}), value: cleaned };
  await supabase
    .from("assignments")
    .update({
      requirements: { ...requirements, providedReadings: nextField, providedSources: nextField },
      updated_at: new Date().toISOString(),
    })
    .eq("paper_id", paperId)
    .eq("user_id", userId);
}

async function loadProvidedReadings(
  supabase: Supabase,
  paperId: string,
  userId: string,
): Promise<ProvidedReading[]> {
  const { data: row } = await supabase
    .from("assignments")
    .select("requirements")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!row?.requirements || typeof row.requirements !== "object") return [];
  const field = (row.requirements as Record<string, unknown>).providedReadings as { value?: ProvidedReading[] } | undefined;
  return field?.value ?? [];
}

export async function persistIntakeSourceCheckResults(
  supabase: Supabase,
  input: { paperId: string; userId: string; results: IntakeSourceCheckResult[] },
): Promise<void> {
  const prior = await loadIntakeSourcePersistState(supabase, input.paperId, input.userId);
  const readings = await loadProvidedReadings(supabase, input.paperId, input.userId);
  const checkCache = mergeCheckCache(prior.checks, input.results.map((r) => r.entry));
  const sourceText = mergeSourceTextCacheWithResults(
    prior.sourceText,
    input.results,
    checkCache,
    prior.checks,
    readings,
  );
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
  await syncAssignmentReadingTitlesFromChecks(supabase, input.paperId, input.userId, checkCache);
}