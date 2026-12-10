import { readFileSync, readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AI_CHECKER_HEURISTIC_GRADE_NOTE,
  AI_CHECKER_IMPROVE_CTA,
  AI_CHECKER_NEXT_THREE_STEP_2,
  AI_CHECKER_NEXT_THREE_STEP_3,
  AI_CHECKER_PAU_PANEL_BODY,
  AI_CHECKER_PAU_PANEL_HEADLINE,
} from "@/lib/ai-checker/copy";
import { AI_CHECKER_MIN_WORDS } from "@/lib/ai-checker/limits";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import { buildAiCheckerNextThreeSteps } from "@/lib/ai-checker/next-three-steps";
import { sanitizeAiCheckerClaimSnapshot } from "@/lib/ai-checker/sanitize-claim-snapshot";
import { buildAiCheckerClaimAutosaves } from "@/lib/server/ai-checker/bootstrap-claim";

vi.mock("server-only", () => ({}));

const CLAIM_TOKEN = "a1b2c3d4-e5f6-4789-a012-3456789abcde";
const minimalDraft = `${"word ".repeat(AI_CHECKER_MIN_WORDS)}`.trim();

const snapshotFixture = {
  v: 1 as const,
  at: Date.now(),
  totalPercent: 72,
  reasoning: "The draft states a clear position.",
  basis: "rubric" as const,
  sections: [
    {
      sectionKey: "intro",
      title: "Introduction",
      scorePercent: 72,
      note: "Clear claim.",
      meetsBar: true,
    },
  ],
  criteria: [
    {
      name: "Thesis",
      weight: 30,
      scorePercent: 70,
      works: "Clear claim.",
      missing: "Sharpen the hook.",
      where: "Introduction",
      why: "Readers need a sharper opening.",
      sectionKeys: ["intro"],
    },
  ],
};

const state = vi.hoisted(() => {
  const userId = "b8b0fd19-0fed-4e20-bb5b-b251e23ebb95";
  const seed = () => ({
    profile: { free_paper_used: false, paper_credits: 0, unlimited_access: false, unlimited_until: null },
    paperInserts: [] as Record<string, unknown>[],
    insertPaperError: null as { code: string } | null,
    markerUpsertFailures: 0,
    profileUpdates: [] as Record<string, unknown>[],
    autosaves: [] as Record<string, unknown>[],
    tables: {
      papers: [] as Record<string, unknown>[],
      paper_autosaves: [] as Record<string, unknown>[],
      assignments: [] as Record<string, unknown>[],
      stage_progress: [] as Record<string, unknown>[],
      profiles: [
        {
          user_id: userId,
          free_paper_used: false,
          paper_credits: 0,
          unlimited_access: false,
          unlimited_until: null,
        },
      ],
    },
    userId,
  });
  return { current: seed(), seed };
});

vi.mock("@/lib/env", async (orig) => ({
  ...(await orig<typeof import("@/lib/env")>()),
  hasSupabaseConfig: () => true,
}));

vi.mock("@/lib/ai-checker/rubric-requirements", () => ({
  requirementsFromAiCheckerRubric: async () => ({
    topic: { value: "School start times", confidence: 0.8, source: "test" },
    promptQuestion: { value: "Argue for later start times.", confidence: 0.8, source: "test" },
    rubricCriteria: { value: [{ name: "Thesis", weight: 30 }], confidence: 0.8, source: "test" },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: state.current.userId } } }),
    },
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const rows = () => (state.current.tables as Record<string, Record<string, unknown>[]>)[table] ?? [];
      const match = () => rows().filter((row) => filters.every(([key, value]) => row[key] === value));
      const api = {
        select() {
          return api;
        },
        eq(key: string, value: unknown) {
          filters.push([key, value]);
          return api;
        },
        limit() {
          return api;
        },
        maybeSingle: async () => ({ data: match()[0] ?? null }),
        insert: async (row: Record<string, unknown> | Record<string, unknown>[]) => {
          const list = Array.isArray(row) ? row : [row];
          if (table === "papers" && state.current.insertPaperError) {
            rows().push(...list);
            return { error: state.current.insertPaperError };
          }
          if (table === "papers") state.current.paperInserts.push(...list);
          rows().push(...list);
          return { error: null };
        },
        update(patch: Record<string, unknown>) {
          const upd = {
            eq(key: string, value: unknown) {
              filters.push([key, value]);
              return upd;
            },
            then(resolve: (value: { error: null }) => void) {
              if (table === "profiles") state.current.profileUpdates.push(patch);
              for (const row of match()) Object.assign(row, patch);
              resolve({ error: null });
            },
          };
          return upd;
        },
        upsert(row: Record<string, unknown> | Record<string, unknown>[]) {
          const list = Array.isArray(row) ? row : [row];
          return {
            then(resolve: (value: { error: { message: string } | null }) => void) {
              const markerFail =
                table === "paper_autosaves" &&
                state.current.markerUpsertFailures > 0 &&
                list.some((entry) => entry.field_key === "server:ai_checker_claim");
              if (markerFail) {
                state.current.markerUpsertFailures -= 1;
                resolve({ error: { message: "marker upsert failed" } });
                return;
              }
              if (table === "paper_autosaves") state.current.autosaves.push(...list);
              for (const entry of list) rows().push({ ...entry });
              resolve({ error: null });
            },
          };
        },
      };
      return api;
    },
  }),
}));

vi.mock("@/lib/papers/account", () => ({
  ensureUserPaper: async (supabase: { from: (t: string) => unknown }, userId: string, paperId?: string) => {
    const { ensureUserPaper: real } = await vi.importActual<typeof import("@/lib/papers/account")>("@/lib/papers/account");
    return real(supabase as never, userId, paperId);
  },
}));

describe("AI checker PR3 claim", () => {
  beforeEach(() => {
    state.current = state.seed();
  });

  it("stores grade history and sentence rows when bootstrapping a claimed paper", () => {
    const { autosaves } = buildAiCheckerClaimAutosaves({ draftText: minimalDraft, snapshot: snapshotFixture });
    const history = autosaves.find((row) => row.field_key === PAU_GRADE_HISTORY_KEY);
    expect(history?.draft_text).toContain('"totalPercent":72');
    expect(autosaves.some((row) => row.field_key.endsWith(":sentences"))).toBe(true);
  });

  it("does not mark free_paper_used until claim and sets it after claim", async () => {
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    expect(state.current.profile.free_paper_used).toBe(false);
    const req = new Request("http://localhost/api/ai-checker/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        claimToken: CLAIM_TOKEN,
        draftText: minimalDraft,
        rubricText: "Thesis /30",
        snapshot: snapshotFixture,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(state.current.profileUpdates.some((row) => row.free_paper_used === true)).toBe(true);
    expect(state.current.paperInserts).toHaveLength(1);
  });

  it("is idempotent: a double claim creates only one paper insert", async () => {
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const body = JSON.stringify({
      claimToken: CLAIM_TOKEN,
      draftText: minimalDraft,
      rubricText: "Thesis /30",
      snapshot: snapshotFixture,
    });
    const req1 = new Request("http://localhost/api/ai-checker/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    const req2 = new Request("http://localhost/api/ai-checker/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    await POST(req1);
    await POST(req2);
    expect(state.current.paperInserts).toHaveLength(1);
  });

  it("never logs the draft text from the claim route", () => {
    const routeSource = readFileSync("app/api/ai-checker/claim/route.ts", "utf8");
    expect(routeSource).not.toMatch(/console\.(log|info|debug|warn|error)/);
    const canary = "CANARY_AI_CHECKER_CLAIM_DRAFT";
    expect(routeSource).not.toContain(canary);
  });

  it("ships verbatim result and heuristic copy", () => {
    const copy = readFileSync("lib/ai-checker/copy.ts", "utf8");
    expect(copy).toContain(AI_CHECKER_PAU_PANEL_HEADLINE);
    expect(copy).toContain(AI_CHECKER_PAU_PANEL_BODY);
    expect(copy).toContain(AI_CHECKER_IMPROVE_CTA);
    expect(copy).toContain(AI_CHECKER_HEURISTIC_GRADE_NOTE);
    expect(copy).toContain(AI_CHECKER_NEXT_THREE_STEP_2);
    expect(copy).toContain(AI_CHECKER_NEXT_THREE_STEP_3);
    const ui = readFileSync("components/ai-checker/ai-checker-grade-result.tsx", "utf8");
    expect(ui).toContain("AI_CHECKER_PAU_PANEL_HEADLINE");
    expect(ui).toContain("AI_CHECKER_HEURISTIC_GRADE_NOTE");
    expect(ui).toContain("buildAiCheckerNextThreeSteps");
    expect(ui).toContain('data-ai-checker-heuristic-label');
    expect(ui).toContain("snapshot.gradeSource === \"heuristic\"");
  });

  it("builds step 1 from the lowest-scoring criterion or section", () => {
    const steps = buildAiCheckerNextThreeSteps({
      ...snapshotFixture,
      sections: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 80, note: "", meetsBar: true },
        { sectionKey: "body", title: "Body", scorePercent: 45, note: "", meetsBar: false },
      ],
      criteria: [
        {
          name: "Evidence",
          weight: 40,
          scorePercent: 50,
          works: "",
          missing: "",
          where: "Body",
          why: "",
          sectionKeys: ["body"],
        },
      ],
    });
    expect(steps[0]).toBe("Open Body and answer its question in your own words.");
    expect(steps[1]).toBe(AI_CHECKER_NEXT_THREE_STEP_2);
    expect(steps[2]).toBe(AI_CHECKER_NEXT_THREE_STEP_3);
  });

  it("uses the weakest-section fallback when the snapshot has no sections or criteria", () => {
    const steps = buildAiCheckerNextThreeSteps({
      ...snapshotFixture,
      sections: [],
      criteria: [],
    });
    expect(steps[0]).toBe("Open your weakest section and answer its question in your own words.");
  });

  it("grade route still does not spend the free paper", () => {
    const gradeRoute = readFileSync("app/api/ai-checker/grade/route.ts", "utf8");
    expect(gradeRoute).not.toContain("ensureUserPaper");
  });

  it("resumes an unfinished checker shell (charged paper, no marker yet)", async () => {
    state.current.tables.papers.push({ id: CLAIM_TOKEN, user_id: state.current.userId });
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claimToken: CLAIM_TOKEN,
          draftText: minimalDraft,
          rubricText: "Rubric",
          snapshot: snapshotFixture,
        }),
      }),
    );
    expect(res.status).toBe(200);
    expect(state.current.paperInserts).toHaveLength(0);
  });

  it("retries after a failed marker write without charging again", async () => {
    state.current.markerUpsertFailures = 1;
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const body = JSON.stringify({
      claimToken: CLAIM_TOKEN,
      draftText: minimalDraft,
      rubricText: "Rubric",
      snapshot: snapshotFixture,
    });
    const first = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
    expect(first.status).toBe(500);
    expect(state.current.paperInserts).toHaveLength(1);
    const second = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      }),
    );
    expect(second.status).toBe(200);
    expect(state.current.paperInserts).toHaveLength(1);
    expect(state.current.profileUpdates.filter((row) => row.free_paper_used === true)).toHaveLength(1);
  });

  it("returns 409 when an existing in-app paper would be overwritten", async () => {
    state.current.tables.papers.push({ id: CLAIM_TOKEN, user_id: state.current.userId });
    state.current.tables.paper_autosaves.push({
      paper_id: CLAIM_TOKEN,
      user_id: state.current.userId,
      field_key: "loop_session",
      draft_text: JSON.stringify({ sections: [] }),
    });
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claimToken: CLAIM_TOKEN,
          draftText: minimalDraft,
          rubricText: "Rubric",
          snapshot: snapshotFixture,
        }),
      }),
    );
    expect(res.status).toBe(409);
    expect(state.current.paperInserts).toHaveLength(0);
  });

  it("resumes a same-token checker claim when the marker is already stored", async () => {
    const { encodeAiCheckerClaimMarker, AI_CHECKER_CLAIM_MARKER_KEY } = await import("@/lib/ai-checker/claim-markers");
    state.current.tables.papers.push({ id: CLAIM_TOKEN, user_id: state.current.userId });
    state.current.tables.paper_autosaves.push({
      paper_id: CLAIM_TOKEN,
      user_id: state.current.userId,
      field_key: AI_CHECKER_CLAIM_MARKER_KEY,
      draft_text: encodeAiCheckerClaimMarker(CLAIM_TOKEN),
    });
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claimToken: CLAIM_TOKEN,
          draftText: minimalDraft,
          rubricText: "Rubric",
          snapshot: snapshotFixture,
        }),
      }),
    );
    expect(res.status).toBe(200);
  });

  it("treats duplicate paper insert as resume after a double tap", async () => {
    state.current.insertPaperError = { code: "23505" };
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claimToken: CLAIM_TOKEN,
          draftText: minimalDraft,
          rubricText: "Rubric",
          snapshot: snapshotFixture,
        }),
      }),
    );
    expect(res.status).toBe(200);
  });

  it("rejects rubric text over the cap", async () => {
    const { AI_CHECKER_MAX_RUBRIC_CHARS } = await import("@/lib/ai-checker/limits");
    const { POST } = await import("@/app/api/ai-checker/claim/route");
    const res = await POST(
      new Request("http://localhost/api/ai-checker/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          claimToken: CLAIM_TOKEN,
          draftText: minimalDraft,
          rubricText: "x".repeat(AI_CHECKER_MAX_RUBRIC_CHARS + 1),
          snapshot: snapshotFixture,
        }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("stores ai_checker snapshot source on claim bootstrap history", () => {
    const { autosaves } = buildAiCheckerClaimAutosaves({
      draftText: minimalDraft,
      snapshot: sanitizeAiCheckerClaimSnapshot({
        ...snapshotFixture,
        totalPercent: 200,
      } as import("@/lib/pau-grade/types").PauGradeSnapshot),
    });
    const history = autosaves.find((row) => row.field_key === PAU_GRADE_HISTORY_KEY);
    expect(history?.draft_text).toContain('"snapshotSource":"ai_checker"');
    expect(history?.draft_text).toContain('"totalPercent":100');
  });
});

describe("AI checker PR3 no draft in checker logs", () => {
  it("grade and claim routes avoid console logging", () => {
    for (const file of ["app/api/ai-checker/grade/route.ts", "app/api/ai-checker/claim/route.ts"]) {
      const src = readFileSync(file, "utf8");
      expect(src).not.toMatch(/console\.(log|info|debug)/);
    }
  });

  it("checker server files do not log draft bodies", () => {
    const dir = "lib/server/ai-checker";
    const files = readdirSync(dir).filter((name) => name.endsWith(".ts"));
    for (const name of files) {
      const src = readFileSync(`${dir}/${name}`, "utf8");
      expect(src).not.toMatch(/console\.(log|info|debug)\([^)]*draftText/);
    }
  });
});