import { unlimitedAccessActive } from "@/lib/papers/unlimited";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export type AccessRow = { userId: string; email: string; active: boolean };

type ProfileRow = {
  user_id: string;
  email: string;
  unlimited_access: boolean | null;
  unlimited_until: string | null;
};

export function toAccessRow(row: ProfileRow, now = Date.now()): AccessRow {
  return {
    userId: row.user_id,
    email: row.email,
    active: unlimitedAccessActive(row, now),
  };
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

export async function listAccessRows(now = Date.now()): Promise<AccessRow[]> {
  const service = createServiceRoleClient();
  const { data } = await service.from("profiles").select("user_id, email, unlimited_access, unlimited_until").order("email");
  return ((data ?? []) as ProfileRow[]).map((row) => toAccessRow(row, now));
}

export async function setAccessByEmail(
  email: string,
  grant: boolean,
): Promise<{ found: false; message: string } | { found: true; row: AccessRow }> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return { found: false, message: "No account for that email." };
  const service = createServiceRoleClient();
  const { data } = await service
    .from("profiles")
    .select("user_id, email, unlimited_access, unlimited_until")
    .ilike("email", normalized)
    .limit(1);
  const row = (Array.isArray(data) ? data[0] : null) as ProfileRow | null;
  if (!row?.user_id) return { found: false, message: "No account for that email." };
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
