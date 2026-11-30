import { unlimitedAccessActive } from "@/lib/papers/unlimited";
import { paperListStatus } from "@/lib/papers/status";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export type AccessRow = { userId: string; email: string; active: boolean; credits: number };

export type RosterRow = AccessRow & {
  paperCount: number;
  latestTitle: string | null;
  latestStatus: string | null;
};

type ProfileRow = {
  user_id: string;
  email: string;
  unlimited_access: boolean | null;
  unlimited_until: string | null;
  paper_credits?: number | null;
};

type PaperRow = {
  user_id?: string;
  title?: string | null;
  current_stage?: number;
  resume?: { screen?: string } | null;
  updated_at?: string | null;
};

export function toAccessRow(row: ProfileRow, now = Date.now()): AccessRow {
  return {
    userId: row.user_id,
    email: row.email,
    active: unlimitedAccessActive(row, now),
    credits: Number(row.paper_credits ?? 0),
  };
}

function isPaperRow(row: PaperRow): row is PaperRow & { user_id: string; current_stage: number } {
  return typeof row.user_id === "string" && typeof row.current_stage === "number";
}

/** Profiles plus a paper count and the newest paper, from rows already loaded. */
export function buildRoster(profiles: ProfileRow[], papers: PaperRow[], now = Date.now()): RosterRow[] {
  const byUser = new Map<string, PaperRow[]>();
  for (const paper of papers) {
    if (!isPaperRow(paper)) continue;
    const list = byUser.get(paper.user_id) ?? [];
    list.push(paper);
    byUser.set(paper.user_id, list);
  }
  return profiles.map((profile) => {
    const owned = byUser.get(profile.user_id) ?? [];
    const latest = owned[0];
    return {
      ...toAccessRow(profile, now),
      paperCount: owned.length,
      latestTitle: latest ? latest.title?.trim() || "Untitled paper" : null,
      latestStatus:
        latest && typeof latest.current_stage === "number"
          ? paperListStatus({ current_stage: latest.current_stage, resume: latest.resume })
          : null,
    };
  });
}

/** Signed-in profile with is_admin. Everyone else is treated as missing. */
export async function requireAdmin(): Promise<{ userId: string } | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (data?.is_admin !== true) return null;
  return { userId: user.id };
}

export async function listAccessRows(now = Date.now()): Promise<RosterRow[]> {
  const service = createServiceRoleClient();
  const [{ data: profiles }, { data: papers }] = await Promise.all([
    service.from("profiles").select("user_id, email, unlimited_access, unlimited_until, paper_credits").order("email"),
    service.from("papers").select("user_id, title, current_stage, resume, updated_at").order("updated_at", { ascending: false }),
  ]);
  return buildRoster((profiles ?? []) as ProfileRow[], (papers ?? []) as PaperRow[], now);
}

async function profileByEmail(email: string): Promise<ProfileRow | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const service = createServiceRoleClient();
  const { data } = await service
    .from("profiles")
    .select("user_id, email, unlimited_access, unlimited_until, paper_credits")
    .ilike("email", normalized)
    .limit(1);
  const row = (Array.isArray(data) ? data[0] : null) as ProfileRow | null;
  return row?.user_id ? row : null;
}

export async function setAccessByEmail(
  email: string,
  grant: boolean,
): Promise<{ found: false; message: string } | { found: true; row: AccessRow }> {
  const row = await profileByEmail(email);
  if (!row) return { found: false, message: "No account for that email." };
  const service = createServiceRoleClient();
  const patch = grant
    ? { unlimited_access: true, unlimited_until: null }
    : { unlimited_access: false };
  // Not applied. A student JWT can still update profiles_own until this runs on the owner database:
  // create or replace function public.profiles_lock_admin_unlimited()
  // returns trigger
  // language plpgsql
  // set search_path = public
  // as $$
  // begin
  //   if current_user in ('service_role', 'supabase_admin', 'postgres') then
  //     return new;
  //   end if;
  //   new.is_admin := old.is_admin;
  //   new.unlimited_access := old.unlimited_access;
  //   new.unlimited_until := old.unlimited_until;
  //   return new;
  // end;
  // $$;
  //
  // drop trigger if exists profiles_lock_admin_unlimited on public.profiles;
  // create trigger profiles_lock_admin_unlimited
  //   before update on public.profiles
  //   for each row
  //   execute function public.profiles_lock_admin_unlimited();
  const { error } = await service.from("profiles").update(patch).eq("user_id", row.user_id);
  if (error) return { found: false, message: "Could not save." };
  return {
    found: true,
    row: toAccessRow(
      { ...row, unlimited_access: grant, unlimited_until: grant ? null : row.unlimited_until },
    ),
  };
}

/** Add or set paper_credits for an account that already exists. Does not create one. */
export async function setCreditsByEmail(
  email: string,
  credits: number,
  mode: "add" | "set",
): Promise<{ found: false; message: string } | { found: true; credits: number; row: AccessRow }> {
  const row = await profileByEmail(email);
  if (!row) return { found: false, message: "No account for that email." };
  const current = Number(row.paper_credits ?? 0);
  const next = mode === "add" ? current + credits : credits;
  if (!Number.isInteger(next) || next < 0) return { found: false, message: "Could not save." };
  const service = createServiceRoleClient();
  const { error } = await service.from("profiles").update({ paper_credits: next }).eq("user_id", row.user_id);
  if (error) return { found: false, message: "Could not save." };
  return { found: true, credits: next, row: toAccessRow({ ...row, paper_credits: next }) };
}
