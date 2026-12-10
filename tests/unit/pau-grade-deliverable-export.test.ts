import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HAND_GRADED_RENDER_VERSION,
  PAU_GRADE_DELIVERABLE_KEY,
} from "@/lib/pau-grade/deliverable-types";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";

const PAPER_ID = "21e8c799-380d-4d82-81e1-0f08869709e1";
const USER_ID = "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));

const state = vi.hoisted(() => {
  const seed = () => ({
    failReadyUpsert: false,
    tables: {
      papers: [
        {
          id: "21e8c799-380d-4d82-81e1-0f08869709e1",
          user_id: "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95",
          title: "Sleep and Schools",
          course: "ENG 101",
          due_date: null,
          assignment_prompt: "Write about school start times.",
          required_length: null,
          citation_style: "MLA",
          is_free_paper: false,
          funded_by: null,
          audio_unlocked: false,
          current_stage: 5,
          resume: {},
        },
      ],
      assignments: [
        {
          paper_id: "21e8c799-380d-4d82-81e1-0f08869709e1",
          user_id: "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95",
          requirements: null,
          raw_text: "Write about school start times.",
          story_angle: null,
          confirmed_at: null,
        },
      ],
      profiles: [
        {
          user_id: "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95",
          display_name: "Maya Rivera",
        },
      ],
      stage_progress: [] as Record<string, unknown>[],
      paper_autosaves: [
        {
          paper_id: "21e8c799-380d-4d82-81e1-0f08869709e1",
          user_id: "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95",
          field_key: "loop_session",
          draft_text: JSON.stringify({
            sections: [
              {
                key: "intro",
                title: "Introduction",
                kind: "intro",
                status: "confirmed",
                ideas: ["Schools should start later."],
              },
            ],
          }),
          submitted: true,
        },
        {
          paper_id: "21e8c799-380d-4d82-81e1-0f08869709e1",
          user_id: "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95",
          field_key: "draft:intro",
          draft_text:
            "Schools across the country still start before 8 a.m., yet teens need more sleep. A later bell would help them pay attention in the first hour.",
          submitted: true,
        },
      ] as Record<string, unknown>[],
    } as Record<string, Record<string, unknown>[]>,
  });
  return { current: seed(), seed };
});

vi.mock("@/lib/server/pau-grade/run-grade", () => ({
  runPauGrade: async () => ({
    v: 1,
    at: 1796880153373,
    totalPercent: 47,
    reasoning: "The opening states the claim and names the sleep research.",
    basis: "rubric" as const,
    sections: [
      {
        sectionKey: "intro",
        title: "Introduction",
        scorePercent: 47,
        note: "The claim is clear, and the evidence is still thin.",
        meetsBar: false,
      },
    ],
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: USER_ID } } }),
    },
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const rows = () => state.current.tables[table] ?? [];
      const match = () => rows().filter((row) => filters.every(([key, value]) => row[key] === value));
      const api = {
        select() {
          return api;
        },
        eq(key: string, value: unknown) {
          filters.push([key, value]);
          return api;
        },
        maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
        then(resolve: (value: { data: Record<string, unknown>[]; error: null }) => void) {
          resolve({ data: match(), error: null });
        },
        update(patch: Record<string, unknown>) {
          const upd = {
            eq(key: string, value: unknown) {
              filters.push([key, value]);
              return upd;
            },
            then(resolve: (value: { error: null }) => void) {
              for (const row of match()) Object.assign(row, patch);
              resolve({ error: null });
            },
          };
          return upd;
        },
        upsert(row: Record<string, unknown>) {
          return {
            then(resolve: (value: { error: { message: string } | null }) => void) {
              const text = String(row.draft_text ?? "");
              if (state.current.failReadyUpsert && text.includes('"status":"ready"')) {
                resolve({ error: { message: "payload too large" } });
                return;
              }
              const list = rows();
              const index = list.findIndex(
                (existing) => existing.paper_id === row.paper_id && existing.field_key === row.field_key,
              );
              if (index >= 0) list[index] = { ...list[index], ...row };
              else list.push({ ...row });
              resolve({ error: null });
            },
          };
        },
      };
      return api;
    },
  }),
}));

function deliverableRow() {
  return state.current.tables.paper_autosaves.find((row) => row.field_key === PAU_GRADE_DELIVERABLE_KEY);
}

describe("Pau grade hand-graded export storage", () => {
  beforeEach(() => {
    state.current = state.seed();
  });

  it("stores the deliverable for the new snapshot and export returns pdf and docx", async () => {
    const { POST } = await import("@/app/api/papers/[paperId]/pau-grade/route");
    const { GET } = await import("@/app/api/papers/[paperId]/pau-grade/hand-export/route");
    const grade = await POST(new Request("http://localhost/api/papers/x/pau-grade", { method: "POST" }), {
      params: Promise.resolve({ paperId: PAPER_ID }),
    });
    expect(grade.status).toBe(200);
    const gradeBody = (await grade.json()) as { snapshot?: { at?: number; totalPercent?: number }; deliverable?: { status?: string } };
    expect(gradeBody.snapshot?.totalPercent).toBe(47);
    expect(gradeBody.deliverable?.status).toBe("ready");

    const stored = deliverableRow();
    expect(stored?.field_key).toBe(PAU_GRADE_DELIVERABLE_KEY);
    const record = JSON.parse(String(stored?.draft_text)) as {
      status: string;
      snapshotAt: number;
      renderVersion?: number;
      pdfBase64?: string;
      docxBase64?: string;
    };
    expect(record.status).toBe("ready");
    expect(record.snapshotAt).toBe(gradeBody.snapshot?.at);
    const history = state.current.tables.paper_autosaves.find((row) => row.field_key === PAU_GRADE_HISTORY_KEY);
    const snaps = JSON.parse(String(history?.draft_text)) as { snapshots: { at: number }[] };
    expect(record.snapshotAt).toBe(snaps.snapshots.at(-1)?.at);

    const ctx = { params: Promise.resolve({ paperId: PAPER_ID }) };
    const pdf = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/pau-grade/hand-export?format=pdf`), ctx);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
    expect(String.fromCharCode(pdfBytes[0]!, pdfBytes[1]!, pdfBytes[2]!, pdfBytes[3]!)).toBe("%PDF");

    const docx = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/pau-grade/hand-export?format=docx`), ctx);
    expect(docx.status).toBe(200);
    expect(docx.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(record.pdfBase64 && record.docxBase64).toBeTruthy();
    expect(record.renderVersion).toBe(HAND_GRADED_RENDER_VERSION);
  });

  it("re-renders stale deliverables on retry and reuses the current version", async () => {
    const { POST: gradePost } = await import("@/app/api/papers/[paperId]/pau-grade/route");
    const { GET: deliverableGet, POST: deliverablePost } = await import(
      "@/app/api/papers/[paperId]/pau-grade/deliverable/route"
    );
    const ctx = { params: Promise.resolve({ paperId: PAPER_ID }) };

    const grade = await gradePost(new Request("http://localhost/api/papers/x/pau-grade", { method: "POST" }), ctx);
    expect(grade.status).toBe(200);

    const stored = deliverableRow();
    const stale = JSON.parse(String(stored?.draft_text)) as {
      status: string;
      pdfBase64?: string;
      generatedAt: number;
      renderVersion?: number;
    };
    stale.renderVersion = 1;
    stored!.draft_text = JSON.stringify(stale);

    const statusBefore = await deliverableGet(new Request("http://localhost/deliverable"), ctx);
    const beforeBody = (await statusBefore.json()) as { ready?: boolean; status?: string };
    expect(beforeBody.ready).toBe(false);
    expect(beforeBody.status).toBe("pending");

    const rebuilt = await deliverablePost(
      new Request("http://localhost/deliverable", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retry: true }),
      }),
      ctx,
    );
    expect(rebuilt.status).toBe(200);
    const rebuiltBody = (await rebuilt.json()) as { ready?: boolean; status?: string };
    expect(rebuiltBody.status).toBe("ready");
    expect(rebuiltBody.ready).toBe(true);

    const fresh = JSON.parse(String(deliverableRow()?.draft_text)) as {
      renderVersion?: number;
      pdfBase64?: string;
      generatedAt: number;
    };
    expect(fresh.renderVersion).toBe(HAND_GRADED_RENDER_VERSION);
    const firstPdf = fresh.pdfBase64;
    const firstGeneratedAt = fresh.generatedAt;

    const cached = await deliverablePost(
      new Request("http://localhost/deliverable", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ retry: true }),
      }),
      ctx,
    );
    expect(cached.status).toBe(200);
    const after = JSON.parse(String(deliverableRow()?.draft_text)) as {
      pdfBase64?: string;
      generatedAt: number;
    };
    expect(after.pdfBase64).toBe(firstPdf);
    expect(after.generatedAt).toBe(firstGeneratedAt);
  });

  it("stores a failed state when the ready upsert errors and does not export", async () => {
    state.current.failReadyUpsert = true;
    const { POST } = await import("@/app/api/papers/[paperId]/pau-grade/route");
    const { GET } = await import("@/app/api/papers/[paperId]/pau-grade/hand-export/route");
    const grade = await POST(new Request("http://localhost/api/papers/x/pau-grade", { method: "POST" }), {
      params: Promise.resolve({ paperId: PAPER_ID }),
    });
    expect(grade.status).toBe(200);
    const gradeBody = (await grade.json()) as { deliverable?: { status?: string; error?: string } };
    expect(gradeBody.deliverable?.status).toBe("failed");
    expect(gradeBody.deliverable?.error).toMatch(/payload too large/i);

    const record = JSON.parse(String(deliverableRow()?.draft_text)) as { status: string; error?: string; pdfBase64?: string };
    expect(record.status).toBe("failed");
    expect(record.error).toMatch(/payload too large/i);
    expect(record.pdfBase64).toBeUndefined();

    const pdf = await GET(new Request(`http://localhost/api/papers/${PAPER_ID}/pau-grade/hand-export?format=pdf`), {
      params: Promise.resolve({ paperId: PAPER_ID }),
    });
    expect(pdf.status).toBe(404);
    const body = (await pdf.json()) as { error?: string };
    expect(body.error).toMatch(/not ready/i);
  });
});