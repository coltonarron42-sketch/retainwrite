import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ensureUserPaper } from "@/lib/papers/account";
import { unlimitedAccessActive } from "@/lib/papers/unlimited";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");

function paperDb(profile: Record<string, unknown> | null) {
  const updates: Record<string, unknown>[] = [];
  const inserts: Record<string, unknown>[] = [];
  const supabase = {
    from(table: string) {
      const api = {
        select: () => api,
        eq: () => api,
        maybeSingle: async () => ({ data: table === "profiles" ? profile : null }),
        insert: async (row: Record<string, unknown>) => {
          inserts.push(row);
          return { error: null };
        },
        update: (row: Record<string, unknown>) => ({
          eq: async () => {
            updates.push(row);
            return { error: null };
          },
        }),
        delete: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
      };
      return api;
    },
  };
  return { supabase: supabase as never, updates, inserts };
}

describe("unlimited access window", () => {
  it("is active only when the flag is on and the end is open or still ahead", () => {
    expect(unlimitedAccessActive({ unlimited_access: true, unlimited_until: null }, NOW)).toBe(true);
    expect(unlimitedAccessActive({ unlimited_access: true, unlimited_until: "2026-12-01T00:00:00.000Z" }, NOW)).toBe(true);
    expect(unlimitedAccessActive({ unlimited_access: true, unlimited_until: "2026-11-01T00:00:00.000Z" }, NOW)).toBe(false);
    expect(unlimitedAccessActive({ unlimited_access: false, unlimited_until: null }, NOW)).toBe(false);
    expect(unlimitedAccessActive(null, NOW)).toBe(false);
  });
});

describe("starting a paper", () => {
  it("does not debit or mark the free paper used when access is active", async () => {
    const db = paperDb({
      free_paper_used: false,
      paper_credits: 0,
      unlimited_access: true,
      unlimited_until: null,
    });
    const created = await ensureUserPaper(db.supabase, "user-1");
    expect(created.ok).toBe(true);
    expect(db.inserts[0]).toMatchObject({ is_free_paper: false, funded_by: null, audio_unlocked: false });
    expect(db.updates).toEqual([]);
  });

  it("does not skip when the end date has passed", async () => {
    const db = paperDb({
      free_paper_used: true,
      paper_credits: 0,
      unlimited_access: true,
      unlimited_until: "2020-01-01T00:00:00.000Z",
    });
    const created = await ensureUserPaper(db.supabase, "user-1");
    expect(created).toMatchObject({ ok: false, status: 402 });
    expect(db.inserts).toEqual([]);
  });

  it("still asks a normal user with no credits to pay", async () => {
    const db = paperDb({ free_paper_used: true, paper_credits: 0, unlimited_access: false, unlimited_until: null });
    const created = await ensureUserPaper(db.supabase, "user-1");
    expect(created).toMatchObject({ ok: false, status: 402 });
  });

  it("still debits a credit for a normal user", async () => {
    const db = paperDb({ free_paper_used: true, paper_credits: 2, unlimited_access: false, unlimited_until: null });
    const created = await ensureUserPaper(db.supabase, "user-1");
    expect(created.ok).toBe(true);
    expect(db.updates[0]).toMatchObject({ paper_credits: 1, free_paper_used: true });
    expect(db.inserts[0]).toMatchObject({ is_free_paper: false, funded_by: "single" });
  });

  it("still gives a non-unlimited user their first paper without a credit", async () => {
    const db = paperDb({ free_paper_used: false, paper_credits: 0, unlimited_access: false, unlimited_until: null });
    const created = await ensureUserPaper(db.supabase, "user-1");
    expect(created.ok).toBe(true);
    expect(db.inserts[0]).toMatchObject({ is_free_paper: true, funded_by: null });
    expect(db.updates[0]).toMatchObject({ free_paper_used: true, paper_credits: 0 });
  });
});

describe("private access page", () => {
  it("is locked with notFound and is not linked from student screens", () => {
    const page = readFileSync("app/admin/access/page.tsx", "utf8");
    expect(page).toContain("notFound()");
    expect(page).toContain("requireAdmin");
    const home = readFileSync("app/admin/page.tsx", "utf8");
    expect(home).toContain("notFound()");
    expect(home).toContain("requireAdmin");
    const sop = readFileSync("app/admin/sop/page.tsx", "utf8");
    expect(sop).toContain("notFound()");
    expect(sop).toContain("requireAdmin");
    const student = [
      "components/app/dashboard.tsx",
      "components/app/new-paper-flow.tsx",
      "components/marketing/site-header.tsx",
      "app/app/layout.tsx",
      "app/app/page.tsx",
      "app/page.tsx",
    ]
      .map((path) => readFileSync(path, "utf8"))
      .join("\n");
    expect(student).not.toMatch(/unlimited/i);
    expect(student).not.toContain("/admin/access");
    expect(student).not.toContain('href="/admin"');
    expect(readFileSync("components/admin/access-panel.tsx", "utf8")).not.toContain("createServiceRoleClient");
    expect(readFileSync("app/api/papers/route.ts", "utf8")).not.toContain("unlimited_access");
    const migrations = readdirSync("supabase/migrations").join("\n");
    expect(migrations).not.toContain("profiles_lock_admin_unlimited");
    const admin = readFileSync("lib/admin/access.ts", "utf8");
    expect(admin).toContain("profiles_lock_admin_unlimited");
    expect(admin).toContain("new.unlimited_access := old.unlimited_access");
  });
});

const gate = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  isAdmin: false,
  profiles: [] as {
    user_id: string;
    email: string;
    unlimited_access: boolean;
    unlimited_until: string | null;
    paper_credits?: number;
  }[],
  papers: [] as {
    user_id: string;
    title: string | null;
    current_stage: number;
    resume: { screen?: string } | null;
    updated_at: string;
  }[],
  writes: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: gate.user } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: gate.user ? { is_admin: gate.isAdmin } : null }),
        }),
      }),
    }),
  }),
  createServiceRoleClient: () => ({
    from: (table: string) => {
      let email = "";
      const api = {
        select: () => api,
        ilike: (_column: string, value: string) => {
          email = value;
          return api;
        },
        order: async () => ({ data: table === "papers" ? gate.papers : gate.profiles, error: null }),
        limit: async () => ({
          data: gate.profiles.filter((row) => row.email.toLowerCase() === email),
          error: null,
        }),
        update: (row: Record<string, unknown>) => ({
          eq: async () => {
            gate.writes.push(row);
            return { error: null };
          },
        }),
      };
      return api;
    },
  }),
}));

describe("access API", () => {
  it("answers 404 for signed-out, student, and a grant attempt", async () => {
    const { GET, POST } = await import("@/app/api/admin/access/route");
    gate.user = null;
    gate.isAdmin = false;
    gate.writes = [];
    expect((await GET()).status).toBe(404);
    gate.user = { id: "student", email: "student@example.com" };
    expect((await GET()).status).toBe(404);
    const denied = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "student@example.com", grant: true }),
      }),
    );
    expect(denied.status).toBe(404);
    expect(gate.writes).toEqual([]);
  });

  it("lets an admin grant and revoke by email, including their own, and does not create a user", async () => {
    const { POST } = await import("@/app/api/admin/access/route");
    gate.user = { id: "owner", email: "owner@example.com" };
    gate.isAdmin = true;
    gate.profiles = [{ user_id: "owner", email: "owner@example.com", unlimited_access: false, unlimited_until: null }];
    gate.writes = [];
    const granted = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        body: JSON.stringify({ email: "Owner@example.com", grant: true }),
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(granted.status).toBe(200);
    expect(gate.writes[0]).toEqual({ unlimited_access: true, unlimited_until: null });
    const missing = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        body: JSON.stringify({ email: "nobody@example.com", grant: true }),
        headers: { "Content-Type": "application/json" },
      }),
    );
    const missingBody = (await missing.json()) as { found: boolean; message: string };
    expect(missingBody.found).toBe(false);
    expect(missingBody.message).toBe("No account for that email.");
    expect(gate.writes).toHaveLength(1);
    const revoked = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        body: JSON.stringify({ email: "owner@example.com", grant: false }),
        headers: { "Content-Type": "application/json" },
      }),
    );
    expect(revoked.status).toBe(200);
    expect(gate.writes[1]).toEqual({ unlimited_access: false });
    expect(JSON.stringify(gate.writes)).not.toMatch(/free_paper_used|audio_unlocked|is_admin/);
  });

  it("lists accounts for an admin and 404s a credit change for everyone else", async () => {
    const { GET, POST } = await import("@/app/api/admin/access/route");
    gate.user = null;
    gate.isAdmin = false;
    gate.writes = [];
    const blocked = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "student@example.com", credits: 3, creditMode: "add" }),
      }),
    );
    expect(blocked.status).toBe(404);
    expect(gate.writes).toEqual([]);

    gate.user = { id: "owner", email: "owner@example.com" };
    gate.isAdmin = true;
    gate.profiles = [
      { user_id: "owner", email: "owner@example.com", unlimited_access: true, unlimited_until: null, paper_credits: 1 },
      { user_id: "qa", email: "qa@example.com", unlimited_access: false, unlimited_until: null, paper_credits: 2 },
    ];
    gate.papers = [
      { user_id: "qa", title: "Sleep", current_stage: 2, resume: { screen: "ready" }, updated_at: "2026-11-02T00:00:00.000Z" },
      { user_id: "qa", title: "Older", current_stage: 1, resume: null, updated_at: "2026-10-01T00:00:00.000Z" },
    ];
    const listed = await GET(new Request("http://local/api/admin/access?email=qa@"));
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as {
      rows: { email: string; credits: number; paperCount: number; latestTitle: string; latestStatus: string; active: boolean }[];
    };
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({
      email: "qa@example.com",
      active: false,
      credits: 2,
      paperCount: 2,
      latestTitle: "Sleep",
      latestStatus: "Ready",
    });
  });

  it("adds or sets credits only for an existing email and does not create an account", async () => {
    const { POST } = await import("@/app/api/admin/access/route");
    gate.user = { id: "owner", email: "owner@example.com" };
    gate.isAdmin = true;
    gate.profiles = [{ user_id: "qa", email: "qa@example.com", unlimited_access: false, unlimited_until: null, paper_credits: 2 }];
    gate.papers = [];
    gate.writes = [];
    const added = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "QA@example.com", credits: 3, creditMode: "add" }),
      }),
    );
    expect(added.status).toBe(200);
    expect(gate.writes[0]).toEqual({ paper_credits: 5 });
    const addedBody = (await added.json()) as { credits: number };
    expect(addedBody.credits).toBe(5);
    const set = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "qa@example.com", credits: 1, creditMode: "set" }),
      }),
    );
    expect((await set.json()) as { credits: number }).toMatchObject({ credits: 1 });
    expect(gate.writes[1]).toEqual({ paper_credits: 1 });
    const missing = await POST(
      new Request("http://local/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "nobody@example.com", credits: 4, creditMode: "add" }),
      }),
    );
    expect((await missing.json()) as { found: boolean }).toEqual({ found: false, message: "No account for that email." });
    expect(gate.writes).toHaveLength(2);
    expect(JSON.stringify(gate.writes)).not.toMatch(/is_admin/);
    expect(readFileSync("lib/admin/access.ts", "utf8")).toContain("createServiceRoleClient");
    expect(readFileSync("app/api/admin/access/route.ts", "utf8")).toContain("requireAdmin");
  });
});
