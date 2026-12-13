import { beforeEach, describe, expect, it, vi } from "vitest";
import * as resumeMod from "@/lib/papers/resume";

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

const PAPER_ID = "0368aa9c-718c-4299-a496-93781b388645";
const USER_ID = "44444444-4444-4444-8444-444444444444";

let paperRow: { id: string; current_stage: number; resume: Record<string, unknown> | null };
let paperUpdates: Record<string, unknown>[] = [];
let autosaveUpserts: Record<string, unknown>[] = [];

function mockTable(name: string) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    in: () => q,
    order: () => q,
    maybeSingle: async () => {
      if (name === "papers") return { data: paperRow, error: null };
      return { data: null, error: null };
    },
    upsert: async (row: Record<string, unknown>) => {
      if (name === "paper_autosaves") autosaveUpserts.push(row);
      return { error: null };
    },
    update: (payload: Record<string, unknown>) => {
      if (name === "papers") {
        paperUpdates.push(payload);
        if ("resume" in payload) {
          paperRow = { ...paperRow, resume: payload.resume as Record<string, unknown> | null };
        }
      }
      return q;
    },
    then: (resolve: (val: { data: unknown[]; error: null }) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve),
  };
  return q;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: USER_ID } }, error: null }),
    },
    from: (name: string) => mockTable(name),
  }),
}));

const ctx = { params: Promise.resolve({ paperId: PAPER_ID }) };

function postJson(body: unknown) {
  return new Request(`http://localhost/api/papers/${PAPER_ID}/autosave`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  paperRow = {
    id: PAPER_ID,
    current_stage: 2,
    resume: { stage: 2, screen: "formatting" },
  };
  paperUpdates = [];
  autosaveUpserts = [];
});

describe("hotfix 392b: autosave resume screen rank guard", () => {
  it("exports resumeScreenRank ordering pre-lock loop screens below post-lock screens", () => {
    const rank = (resumeMod as Record<string, unknown>).resumeScreenRank as
      | ((screen: string | null | undefined) => number)
      | undefined;
    expect(typeof rank).toBe("function");
    expect(rank!("stance")).toBe(0);
    expect(rank!("ready")).toBe(0);
    expect(rank!("outline")).toBe(0);
    expect(rank!(null)).toBe(0);
    expect(rank!("drafting")).toBeGreaterThan(rank!("stance"));
    expect(rank!("flow_checks")).toBeGreaterThan(rank!("drafting"));
    expect(rank!("formatting")).toBeGreaterThan(rank!("flow_checks"));
    expect(rank!("export")).toBeGreaterThan(rank!("formatting"));
    expect(rank!("pau_grade")).toBeGreaterThan(rank!("export"));
  });

  it("blocks stage-2 stance, ready, outline, and bare pointers from overwriting a stored formatting screen while saving the field", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/autosave/route");

    const stanceRes = await POST(
      postJson({
        fieldKey: "stance:step",
        text: "body",
        submitted: false,
        resume: { stage: 2, sectionKey: "body", screen: "stance" },
      }),
      ctx,
    );
    expect(stanceRes.status).toBe(200);
    expect(await stanceRes.json()).toEqual({ ok: true });
    expect(autosaveUpserts.length).toBe(1);
    expect(autosaveUpserts[0]?.field_key).toBe("stance:step");
    expect(autosaveUpserts[0]?.draft_text).toBe("body");
    expect(paperUpdates).toEqual([]);
    expect(paperRow.resume).toEqual({ stage: 2, screen: "formatting" });

    for (const resume of [
      { stage: 2, screen: "ready" },
      { stage: 2, screen: "outline" },
      { stage: 2 },
    ]) {
      const res = await POST(
        postJson({
          fieldKey: "stance:body:draft",
          text: "Note check",
          submitted: false,
          resume,
        }),
        ctx,
      );
      expect(res.status).toBe(200);
      expect(paperUpdates).toEqual([]);
      expect(paperRow.resume).toEqual({ stage: 2, screen: "formatting" });
    }
  });

  it("still writes same-or-later post-lock pointers like export at current_stage 2", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/autosave/route");

    const exportRes = await POST(
      postJson({
        fieldKey: "draft:conclusion",
        text: "Final student sentence.",
        submitted: false,
        resume: { stage: 2, screen: "export" },
      }),
      ctx,
    );
    expect(exportRes.status).toBe(200);
    expect(autosaveUpserts.length).toBe(1);
    expect(paperUpdates.length).toBe(1);
    expect(paperRow.resume).toEqual({ stage: 2, screen: "export" });
  });
});
