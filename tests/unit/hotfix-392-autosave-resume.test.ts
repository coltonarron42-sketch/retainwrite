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

const PAPER_ID = "33333333-3333-4333-8333-333333333333";
const USER_ID = "44444444-4444-4444-8444-444444444444";

let paperRow: { id: string; current_stage: number; resume: Record<string, unknown> | null };
let paperUpdates: Record<string, unknown>[] = [];
let autosaveUpserts: Record<string, unknown>[] = [];

function mockTable(name: string) {
  const filters: Record<string, unknown> = {};
  const q: Record<string, unknown> = {
    select: () => q,
    eq: (col: string, val: unknown) => {
      filters[col] = val;
      return q;
    },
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
    current_stage: 5,
    resume: { stage: 5, screen: "flow_checks" },
  };
  paperUpdates = [];
  autosaveUpserts = [];
});

describe("hotfix 392: autosave resume integrity guard", () => {
  it("exports resumeWriteAllowed that rejects lower-stage pointers and allows same or later stages", () => {
    const helper = (resumeMod as Record<string, unknown>).resumeWriteAllowed as
      | ((resumeStage: number, paperStage: number) => boolean)
      | undefined;
    expect(typeof helper).toBe("function");
    expect(helper!(2, 5)).toBe(false);
    expect(helper!(4, 5)).toBe(false);
    expect(helper!(5, 5)).toBe(true);
    expect(helper!(6, 5)).toBe(true);
  });

  it("ignores a lower-stage resume pointer on a stage-5 paper while still saving the field", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/autosave/route");
    const res = await POST(
      postJson({
        fieldKey: "draft:body1",
        text: "Student drafted sentence.",
        submitted: false,
        resume: { stage: 2, screen: "ready" },
      }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(autosaveUpserts.length).toBe(1);
    expect(autosaveUpserts[0]?.field_key).toBe("draft:body1");
    expect(autosaveUpserts[0]?.draft_text).toBe("Student drafted sentence.");
    expect(paperUpdates).toEqual([]);
    expect(paperRow.resume).toEqual({ stage: 5, screen: "flow_checks" });
  });

  it("still writes same-stage and later-stage resume pointers", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/autosave/route");

    const sameRes = await POST(
      postJson({
        fieldKey: "draft:body1",
        text: "Same stage edit.",
        submitted: false,
        resume: { stage: 5, sectionKey: "body1", screen: "drafting" },
      }),
      ctx,
    );
    expect(sameRes.status).toBe(200);
    expect(paperUpdates.length).toBe(1);
    expect(paperRow.resume).toEqual({ stage: 5, sectionKey: "body1", screen: "drafting" });

    const laterRes = await POST(
      postJson({
        fieldKey: "draft:body1",
        text: "Later stage pointer.",
        submitted: false,
        resume: { stage: 6, screen: "export" },
      }),
      ctx,
    );
    expect(laterRes.status).toBe(200);
    expect(paperUpdates.length).toBe(2);
    expect(paperRow.resume).toEqual({ stage: 6, screen: "export" });
  });
});
