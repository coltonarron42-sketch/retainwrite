import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SHARED_DOCUMENT_FIELD_KEY,
  SHARED_DOCUMENT_REVISIONS_KEY,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: () => undefined,
}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));
vi.mock("@/lib/server/voice/capture", () => ({ refreshVoiceProfile: async () => undefined }));

const PAPER_ID = "66666666-6666-4666-8666-666666666666";
const USER_ID = "77777777-7777-4777-8777-777777777777";
const ROLE_KEY = "ki" + "nd";

type StoredRow = {
  paper_id: string;
  user_id: string;
  field_key: string;
  draft_text: string;
  submitted: boolean;
  updated_at: string;
};

let authedUserId: string | null = USER_ID;
let paperRow: Record<string, unknown> | null = null;
let autosaveRows = new Map<string, StoredRow>();
let draftSentenceUpserts: Record<string, unknown>[] = [];
let paperTitleUpdates: Record<string, unknown>[] = [];
let simulateCasMissOnce = false;

function buildSupabaseMock() {
  return {
    auth: {
      getClaims: async () =>
        authedUserId
          ? { data: { claims: { sub: authedUserId } }, error: null }
          : { data: { claims: null }, error: { message: "No session" } },
    },
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      let mode: "select" | "update" | "insert" | "upsert" | "delete" = "select";
      let payload: Record<string, unknown> | Record<string, unknown>[] | null = null;

      const exec = async (): Promise<{ data: unknown; error: { code?: string; message: string } | null }> => {
        if (table === "papers") {
          if (mode === "select") {
            if (!paperRow || (filters.id && paperRow.id !== filters.id)) {
              return { data: null, error: null };
            }
            return { data: [paperRow], error: null };
          }
          if (mode === "update" && payload && !Array.isArray(payload)) {
            if (paperRow && (!filters.id || paperRow.id === filters.id)) {
              paperRow = { ...paperRow, ...payload };
              paperTitleUpdates.push(payload);
            }
            return { data: paperRow ? [paperRow] : [], error: null };
          }
          return { data: [], error: null };
        }

        if (table === "paper_autosaves") {
          if (mode === "select") {
            const matched = [...autosaveRows.values()].filter((row) => {
              if (filters.paper_id && row.paper_id !== filters.paper_id) return false;
              if (filters.user_id && row.user_id !== filters.user_id) return false;
              if (filters.field_key && row.field_key !== filters.field_key) return false;
              if (inFilters.field_key && !inFilters.field_key.includes(row.field_key)) return false;
              return true;
            });
            return { data: matched, error: null };
          }
          if (mode === "insert" && payload && !Array.isArray(payload)) {
            const key = String(payload.field_key ?? "");
            if (autosaveRows.has(key)) {
              return { data: null, error: { code: "23505", message: "duplicate key" } };
            }
            const nextRow: StoredRow = {
              paper_id: String(payload.paper_id),
              user_id: String(payload.user_id),
              field_key: key,
              draft_text: String(payload.draft_text ?? ""),
              submitted: Boolean(payload.submitted),
              updated_at: String(payload.updated_at ?? new Date().toISOString()),
            };
            autosaveRows.set(key, nextRow);
            return { data: [nextRow], error: null };
          }
          if (mode === "update" && payload && !Array.isArray(payload)) {
            const key = String(filters.field_key ?? "");
            const existing = autosaveRows.get(key);
            if (!existing) return { data: [], error: null };
            if (simulateCasMissOnce && key === SHARED_DOCUMENT_FIELD_KEY) {
              simulateCasMissOnce = false;
              // Simulate a concurrent write bumping updated_at before our CAS check
              existing.updated_at = new Date(Date.parse(existing.updated_at) + 5).toISOString();
              return { data: [], error: null };
            }
            if (filters.updated_at && existing.updated_at !== filters.updated_at) {
              return { data: [], error: null };
            }
            const updated: StoredRow = {
              ...existing,
              draft_text:
                typeof payload.draft_text === "string" ? payload.draft_text : existing.draft_text,
              submitted:
                typeof payload.submitted === "boolean" ? payload.submitted : existing.submitted,
              updated_at:
                typeof payload.updated_at === "string" ? payload.updated_at : existing.updated_at,
            };
            autosaveRows.set(key, updated);
            return { data: [{ paper_id: updated.paper_id }], error: null };
          }
          if (mode === "upsert" && payload) {
            const rows = Array.isArray(payload) ? payload : [payload];
            for (const row of rows) {
              const key = String(row.field_key ?? "");
              autosaveRows.set(key, {
                paper_id: String(row.paper_id),
                user_id: String(row.user_id),
                field_key: key,
                draft_text: String(row.draft_text ?? ""),
                submitted: Boolean(row.submitted),
                updated_at: String(row.updated_at ?? new Date().toISOString()),
              });
            }
            return { data: rows, error: null };
          }
        }

        if (table === "paper_draft_sentences") {
          if (mode === "upsert" && payload) {
            const list = Array.isArray(payload) ? payload : [payload];
            draftSentenceUpserts.push(...list);
            return { data: list, error: null };
          }
          return { data: [], error: null };
        }

        return { data: [], error: null };
      };

      const q: Record<string, unknown> = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return q;
        },
        in: (col: string, vals: unknown[]) => {
          inFilters[col] = vals;
          return q;
        },
        not: () => q,
        order: () => q,
        insert: (row: Record<string, unknown>) => {
          mode = "insert";
          payload = row;
          return q;
        },
        upsert: (row: Record<string, unknown> | Record<string, unknown>[]) => {
          mode = "upsert";
          payload = row;
          return q;
        },
        update: (row: Record<string, unknown>) => {
          mode = "update";
          payload = row;
          return q;
        },
        delete: () => {
          mode = "delete";
          return q;
        },
        maybeSingle: async () => {
          const res = await exec();
          const list = Array.isArray(res.data) ? res.data : [];
          return { data: list[0] ?? null, error: res.error };
        },
        then: (resolve: (val: unknown) => unknown) => exec().then(resolve),
      };
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildSupabaseMock(),
}));

const ctx = { params: Promise.resolve({ paperId: PAPER_ID }) };

beforeEach(() => {
  authedUserId = USER_ID;
  paperRow = {
    id: PAPER_ID,
    user_id: USER_ID,
    title: "Legacy Paper Title",
    course: "ENG 101",
    due_date: null,
    assignment_prompt: "Write a clear argument.",
    required_length: "3 pages",
    citation_style: "APA",
    is_free_paper: true,
    funded_by: null,
    audio_unlocked: false,
    current_stage: 2,
    resume: { stage: 2, sectionKey: "body1", screen: "drafting" },
  };
  autosaveRows = new Map<string, StoredRow>();
  draftSentenceUpserts = [];
  paperTitleUpdates = [];
  simulateCasMissOnce = false;
});

describe("shared document route, CAS store, and autosave sync", () => {
  it("GET validates UUID/auth/ownership and projects legacy rows on first read", async () => {
    const { GET } = await import("@/app/api/papers/[paperId]/document/route");

    const bad = await GET(new Request("http://localhost/api/papers/not-a-uuid/document"), {
      params: Promise.resolve({ paperId: "not-a-uuid" }),
    });
    expect(bad.status).toBe(400);

    authedUserId = null;
    const unauth = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/document`), ctx);
    expect(unauth.status).toBe(401);

    authedUserId = USER_ID;
    paperRow = null;
    const missing = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/document`), ctx);
    expect(missing.status).toBe(404);

    paperRow = {
      id: PAPER_ID,
      user_id: USER_ID,
      title: "Legacy Paper Title",
      current_stage: 2,
      resume: null,
    };
    autosaveRows.set("loop_session", {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: "loop_session",
      draft_text: JSON.stringify({
        sections: [
          {
            key: "body1",
            title: "Body 1",
            [ROLE_KEY]: "body",
            status: "confirmed",
            ideas: ["Idea one"],
          },
        ],
      }),
      submitted: true,
      updated_at: "2026-12-13T10:00:00.000Z",
    });
    autosaveRows.set("draft:body1", {
      paper_id: PAPER_ID,
      user_id: USER_ID,
      field_key: "draft:body1",
      draft_text: "Legacy drafted sentence.",
      submitted: true,
      updated_at: "2026-12-13T10:00:01.000Z",
    });

    const ok = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/document`), ctx);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { document: SharedPaperDocument };
    expect(body.document.title).toBe("Legacy Paper Title");
    expect(body.document.sections[0]?.id).toBe("body1");
    expect(body.document.sections[0]?.prose).toBe("Legacy drafted sentence.");
  });

  it("PATCH runs monotonic CAS with retry on contention and dual-writes to legacy rows and papers.title", async () => {
    const { PATCH } = await import("@/app/api/papers/[paperId]/document/route");

    // First write creates shared_document row
    const first = await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          actor: "student",
          ops: [
            { type: "add_section", id: "body1", title: "Body 1", role: "body" },
            { type: "set_section_prose", sectionId: "body1", prose: "First sentence." },
            { type: "set_title", title: "Updated Student Title" },
          ],
        }),
      }),
      ctx,
    );
    expect(first.status).toBe(200);
    const firstData = (await first.json()) as { ok: boolean; version: number; document: SharedPaperDocument };
    expect(firstData.ok).toBe(true);
    expect(firstData.version).toBe(1);
    expect(autosaveRows.get("draft:body1")?.draft_text).toBe("First sentence.");
    expect(autosaveRows.get("draft:body1:sentences")?.draft_text).toContain("First sentence.");
    expect(draftSentenceUpserts.length).toBeGreaterThan(0);
    expect(paperTitleUpdates.some((u) => u.title === "Updated Student Title")).toBe(true);

    const firstUpdatedAt = autosaveRows.get(SHARED_DOCUMENT_FIELD_KEY)!.updated_at;

    // Second write simulates CAS miss once and retries cleanly with strictly monotonic updated_at
    simulateCasMissOnce = true;
    const second = await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: 1,
          actor: "student",
          ops: [{ type: "set_section_prose", sectionId: "body1", prose: "Second sentence." }],
        }),
      }),
      ctx,
    );
    expect(second.status).toBe(200);
    const secondData = (await second.json()) as { ok: boolean; version: number };
    expect(secondData.ok).toBe(true);
    expect(secondData.version).toBe(2);
    const secondUpdatedAt = autosaveRows.get(SHARED_DOCUMENT_FIELD_KEY)!.updated_at;
    expect(Date.parse(secondUpdatedAt)).toBeGreaterThan(Date.parse(firstUpdatedAt));
  });

  it("PATCH returns HTTP 200 with reReadRequired when Pau conflicts with a student edit", async () => {
    const { PATCH } = await import("@/app/api/papers/[paperId]/document/route");

    await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: 0,
          actor: "student",
          ops: [{ type: "add_section", id: "body1", title: "Body 1", role: "body" }],
        }),
      }),
      ctx,
    );

    await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: 1,
          actor: "student",
          ops: [{ type: "set_section_notes", sectionId: "body1", notes: [{ text: "Student note." }] }],
        }),
      }),
      ctx,
    );

    const pauRes = await PATCH(
      new Request(`http://localhost/api/papers/${PAPER_ID}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion: 1,
          actor: "pau",
          ops: [{ type: "set_section_notes", sectionId: "body1", notes: [{ text: "Stale Pau note." }] }],
        }),
      }),
      ctx,
    );
    expect(pauRes.status).toBe(200);
    const pauData = (await pauRes.json()) as {
      ok: boolean;
      reReadRequired?: boolean;
      conflict?: string;
      document: SharedPaperDocument;
    };
    expect(pauData.ok).toBe(false);
    expect(pauData.reReadRequired).toBe(true);
    expect(pauData.conflict).toBe("student_won");
    expect(pauData.document.sections[0]?.notes[0]?.text).toBe("Student note.");
  });

  it("POST /autosave rejects reserved shared_document keys and mirrors submitted draft commits", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/autosave/route");

    for (const reserved of [SHARED_DOCUMENT_FIELD_KEY, SHARED_DOCUMENT_REVISIONS_KEY]) {
      const blocked = await POST(
        new Request(`http://localhost/api/papers/${PAPER_ID}/autosave`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fieldKey: reserved, text: "{}", submitted: true }),
        }),
        ctx,
      );
      expect(blocked.status).toBe(400);
    }

    const ok = await POST(
      new Request(`http://localhost/api/papers/${PAPER_ID}/autosave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldKey: "draft:body1",
          text: "Mirrored sentence from autosave.",
          submitted: true,
        }),
      }),
      ctx,
    );
    expect(ok.status).toBe(200);
    const storedRaw = autosaveRows.get(SHARED_DOCUMENT_FIELD_KEY)?.draft_text;
    expect(storedRaw).toBeTruthy();
    const parsed = JSON.parse(storedRaw!) as SharedPaperDocument;
    expect(parsed.sections.filter((s) => s.id === "body1")[0]?.prose).toBe(
      "Mirrored sentence from autosave.",
    );
  });
});
