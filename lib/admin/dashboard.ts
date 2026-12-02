import { PACK3_CREDITS } from "@/lib/config";
import { unlimitedAccessActive } from "@/lib/papers/unlimited";
import { paperListStatus } from "@/lib/papers/status";
import { createServiceRoleClient } from "@/lib/supabase/server";

const ROW_CAP = 1000;

export type DashProfile = {
  user_id: string;
  email: string;
  created_at?: string | null;
  unlimited_access?: boolean | null;
  unlimited_until?: string | null;
  paper_credits?: number | null;
};

export type DashPaper = {
  id?: string;
  user_id?: string;
  title?: string | null;
  current_stage?: number;
  resume?: { screen?: string; sectionKey?: string | null } | null;
  created_at?: string | null;
  updated_at?: string | null;
  funded_by?: string | null;
  is_free_paper?: boolean | null;
};

export type DashPurchase = {
  user_id?: string;
  kind?: string | null;
  amount_cents?: number | null;
  status?: string | null;
  created_at?: string | null;
};

export type AccountView = {
  email: string;
  signedUp: string | null;
  papers: number;
  furthestStage: number | null;
  creditsRemaining: number;
  unlimited: "on" | "off";
  ready: number;
  inProgress: number;
  lastActivity: string | null;
};

export type PaperView = {
  email: string;
  title: string;
  stage: number;
  status: string;
  updatedAt: string | null;
};

export type OwnerDashboard = {
  accounts: AccountView[];
  papers: PaperView[];
  signups: number;
  activeThisWeek: number;
  started: number;
  finished: number;
  inProgress: number;
  byStatus: { label: string; count: number }[];
  byStage: { stage: number; count: number }[];
  sectionDropOff: { key: string; count: number }[] | null;
  sectionMissing: number;
  cameBack: number;
  cameBackUnknown: number;
  revenueCents: number;
  paidByKind: { kind: string; count: number; cents: number }[];
  packCreditsPurchased: number;
  creditsRemaining: number;
  /** No spend ledger exists. Remaining credits and paid purchases are the records we have. */
  creditsUsed: null;
  unlimitedGranted: number;
  unlimitedActive: number;
  capped: boolean;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function withinWeek(iso: string | null | undefined, now: number): boolean {
  if (!iso) return false;
  const at = Date.parse(iso);
  return !Number.isNaN(at) && at <= now && now - at < WEEK_MS;
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

function utcDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return new Date(at).toISOString().slice(0, 10);
}

function isPaper(row: DashPaper): row is DashPaper & { user_id: string; current_stage: number } {
  return typeof row.user_id === "string" && typeof row.current_stage === "number";
}

/** Counts and account rows from data already stored. Missing facts stay unset. */
export function buildOwnerDashboard(
  profiles: DashProfile[],
  papers: DashPaper[],
  purchases: DashPurchase[],
  now = Date.now(),
): OwnerDashboard {
  const owned = new Map<string, (DashPaper & { user_id: string; current_stage: number })[]>();
  for (const paper of papers) {
    if (!isPaper(paper)) continue;
    const list = owned.get(paper.user_id) ?? [];
    list.push(paper);
    owned.set(paper.user_id, list);
  }

  const accounts: AccountView[] = profiles.map((profile) => {
    const list = owned.get(profile.user_id) ?? [];
    let furthest: number | null = null;
    let ready = 0;
    let last: string | null = null;
    for (const paper of list) {
      furthest = furthest == null ? paper.current_stage : Math.max(furthest, paper.current_stage);
      const status = paperListStatus({ current_stage: paper.current_stage, resume: paper.resume });
      if (status === "Ready") ready += 1;
      const stamp = paper.updated_at ?? paper.created_at ?? null;
      if (stamp && (!last || Date.parse(stamp) > Date.parse(last))) last = stamp;
    }
    return {
      email: profile.email,
      signedUp: profile.created_at ?? null,
      papers: list.length,
      furthestStage: furthest,
      creditsRemaining: Number(profile.paper_credits ?? 0),
      unlimited: unlimitedAccessActive(profile, now) ? "on" : "off",
      ready,
      inProgress: list.length - ready,
      lastActivity: later(last, profile.created_at ?? null),
    };
  });
  accounts.sort((a, b) => a.email.localeCompare(b.email));

  const emailByUser = new Map(profiles.map((profile) => [profile.user_id, profile.email]));
  const paperViews: PaperView[] = papers.flatMap((paper) => {
    if (!isPaper(paper)) return [];
    return [
      {
        email: emailByUser.get(paper.user_id) ?? "",
        title: paper.title?.trim() || "Untitled paper",
        stage: paper.current_stage,
        status: paperListStatus({ current_stage: paper.current_stage, resume: paper.resume }),
        updatedAt: paper.updated_at ?? paper.created_at ?? null,
      },
    ];
  });
  paperViews.sort((a, b) => Date.parse(b.updatedAt ?? "") - Date.parse(a.updatedAt ?? ""));

  const activeThisWeek = profiles.filter((profile) => {
    if (withinWeek(profile.created_at, now)) return true;
    return (owned.get(profile.user_id) ?? []).some(
      (paper) => withinWeek(paper.updated_at, now) || withinWeek(paper.created_at, now),
    );
  }).length;

  const counted = papers.filter(isPaper);
  const finished = counted.filter(
    (paper) => paperListStatus({ current_stage: paper.current_stage, resume: paper.resume }) === "Ready",
  ).length;
  const open = counted.filter(
    (paper) => paperListStatus({ current_stage: paper.current_stage, resume: paper.resume }) !== "Ready",
  );

  const statusCounts = new Map<string, number>();
  const stageCounts = new Map<number, number>();
  const sectionCounts = new Map<string, number>();
  let sectionMissing = 0;
  for (const paper of open) {
    const label = paperListStatus({ current_stage: paper.current_stage, resume: paper.resume });
    statusCounts.set(label, (statusCounts.get(label) ?? 0) + 1);
    stageCounts.set(paper.current_stage, (stageCounts.get(paper.current_stage) ?? 0) + 1);
    const key = paper.resume?.sectionKey?.trim();
    if (key) sectionCounts.set(key, (sectionCounts.get(key) ?? 0) + 1);
    else sectionMissing += 1;
  }

  let cameBack = 0;
  let cameBackUnknown = 0;
  for (const profile of profiles) {
    const start = utcDay(profile.created_at);
    if (!start) {
      cameBackUnknown += 1;
      continue;
    }
    const stamps = owned.get(profile.user_id) ?? [];
    const returned = stamps.some((paper) => {
      const created = utcDay(paper.created_at);
      const updated = utcDay(paper.updated_at);
      return (created != null && created > start) || (updated != null && updated > start);
    });
    if (returned) cameBack += 1;
  }

  const paid = purchases.filter((row) => row.status === "paid" && typeof row.amount_cents === "number");
  const kindMap = new Map<string, { count: number; cents: number }>();
  let packCreditsPurchased = 0;
  for (const row of paid) {
    const kind = row.kind?.trim() || "unknown";
    const slot = kindMap.get(kind) ?? { count: 0, cents: 0 };
    slot.count += 1;
    slot.cents += row.amount_cents ?? 0;
    kindMap.set(kind, slot);
    if (kind === "pack3") packCreditsPurchased += PACK3_CREDITS;
  }

  const capped =
    profiles.length >= ROW_CAP || papers.length >= ROW_CAP || purchases.length >= ROW_CAP;

  return {
    accounts,
    papers: paperViews,
    signups: profiles.length,
    activeThisWeek,
    started: counted.length,
    finished,
    inProgress: open.length,
    byStatus: [...statusCounts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => a.label.localeCompare(b.label)),
    byStage: [...stageCounts.entries()].map(([stage, count]) => ({ stage, count })).sort((a, b) => a.stage - b.stage),
    sectionDropOff: sectionCounts.size
      ? [...sectionCounts.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => a.key.localeCompare(b.key))
      : null,
    sectionMissing,
    cameBack,
    cameBackUnknown,
    revenueCents: paid.reduce((sum, row) => sum + (row.amount_cents ?? 0), 0),
    paidByKind: [...kindMap.entries()].map(([kind, slot]) => ({ kind, ...slot })).sort((a, b) => a.kind.localeCompare(b.kind)),
    packCreditsPurchased,
    creditsRemaining: profiles.reduce((sum, row) => sum + Number(row.paper_credits ?? 0), 0),
    creditsUsed: null,
    unlimitedGranted: profiles.filter((row) => row.unlimited_access === true).length,
    unlimitedActive: profiles.filter((row) => unlimitedAccessActive(row, now)).length,
    capped,
  };
}

export async function loadOwnerDashboard(now = Date.now()): Promise<OwnerDashboard | null> {
  try {
    const service = createServiceRoleClient();
    const [{ data: profiles, error: profileError }, { data: papers, error: paperError }, { data: purchases, error: purchaseError }] =
      await Promise.all([
        service
          .from("profiles")
          .select("user_id, email, created_at, unlimited_access, unlimited_until, paper_credits")
          .order("email")
          .limit(ROW_CAP),
        service
          .from("papers")
          .select("id, user_id, title, current_stage, resume, created_at, updated_at, funded_by, is_free_paper")
          .order("updated_at", { ascending: false })
          .limit(ROW_CAP),
        service
          .from("purchases")
          .select("user_id, kind, amount_cents, status, created_at")
          .order("created_at", { ascending: false })
          .limit(ROW_CAP),
      ]);
    if (profileError || paperError || purchaseError) return null;
    return buildOwnerDashboard(
      (profiles ?? []) as DashProfile[],
      (papers ?? []) as DashPaper[],
      (purchases ?? []) as DashPurchase[],
      now,
    );
  } catch {
    return null;
  }
}
