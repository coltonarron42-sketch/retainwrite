import "server-only";

import { parseFlowProgress } from "@/lib/flow-checks/progress";
import { parseFlowFormattingResult, type FlowFormattingResult } from "@/lib/flow-checks/formatting";
import type { FlowAnalysis, FlowChecksProgress } from "@/lib/flow-checks/types";
import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_FORMATTING_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function readFlowAnalysis(paperId: string, userId: string): Promise<FlowAnalysis | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .eq("field_key", FLOW_CHECKS_ANALYSIS_KEY)
    .maybeSingle();
  if (!data?.draft_text) return null;
  try {
    const parsed = JSON.parse(data.draft_text) as FlowAnalysis;
    return parsed?.v === 1 && Array.isArray(parsed.flags) ? parsed : null;
  } catch {
    return null;
  }
}

export async function writeFlowAnalysis(paperId: string, userId: string, analysis: FlowAnalysis): Promise<void> {
  if (!hasSupabaseConfig()) return;
  const supabase = await createClient();
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      field_key: FLOW_CHECKS_ANALYSIS_KEY,
      draft_text: JSON.stringify(analysis),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
}

export async function writeFlowProgress(paperId: string, userId: string, progress: FlowChecksProgress): Promise<void> {
  if (!hasSupabaseConfig()) return;
  const supabase = await createClient();
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      field_key: FLOW_CHECKS_PROGRESS_KEY,
      draft_text: JSON.stringify(progress),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
}

export async function readFlowFormatting(paperId: string, userId: string): Promise<FlowFormattingResult | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("paper_autosaves")
    .select("draft_text")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .eq("field_key", FLOW_CHECKS_FORMATTING_KEY)
    .maybeSingle();
  return parseFlowFormattingResult(data?.draft_text);
}

export async function writeFlowFormatting(
  paperId: string,
  userId: string,
  result: FlowFormattingResult,
): Promise<void> {
  if (!hasSupabaseConfig()) return;
  const supabase = await createClient();
  await supabase.from("paper_autosaves").upsert(
    {
      paper_id: paperId,
      user_id: userId,
      field_key: FLOW_CHECKS_FORMATTING_KEY,
      draft_text: JSON.stringify(result),
      submitted: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "paper_id,field_key" },
  );
}

export { parseFlowProgress };