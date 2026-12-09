// SOP: coaching only, never generate submission text

export type IntakeSourceCheckStatus = "readable_full" | "abstract_only" | "unreadable";

export type IntakeSourceCheckVia = "direct" | "unpaywall" | "openalex" | "s2" | "pmc" | "upload";

export type IntakeSourceCheckEntry = {
  url: string;
  status: IntakeSourceCheckStatus;
  via: IntakeSourceCheckVia;
  charCount: number;
  /** Key in flow_checks source_text cache */
  cacheTitle: string;
  checkedAt: string;
};

export type IntakeSourceCheckCache = {
  v: 1;
  byUrl: Record<string, IntakeSourceCheckEntry>;
};

export function intakeSourceCheckCacheKey(paperId: string): string {
  return `intake:source_check:${paperId}`;
}

export function normalizeIntakeSourceCheckCache(raw: unknown): IntakeSourceCheckCache | null {
  if (!raw || typeof raw !== "object") return null;
  const v = (raw as { v?: number }).v;
  const byUrl = (raw as { byUrl?: Record<string, IntakeSourceCheckEntry> }).byUrl;
  if (v !== 1 || !byUrl || typeof byUrl !== "object") return null;
  return { v: 1, byUrl };
}

export function readIntakeSourceCheckCacheFromSaves(
  saves: { field_key?: string | null; draft_text?: string | null }[] | null | undefined,
  paperId: string,
): IntakeSourceCheckCache | null {
  const key = intakeSourceCheckCacheKey(paperId);
  const row = (saves ?? []).find((r) => r.field_key === key);
  if (!row?.draft_text) return null;
  try {
    return normalizeIntakeSourceCheckCache(JSON.parse(row.draft_text));
  } catch {
    return null;
  }
}