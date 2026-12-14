// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("server-only", () => ({}));
vi.mock("next/link", () => ({
  default: (props: { href: string; children?: React.ReactNode; className?: string }) =>
    createElement("a", { href: props.href, className: props.className }, props.children),
}));
vi.mock("@/components/papers/export-actions", () => ({ ExportActions: () => null }));
vi.mock("@/components/papers/hand-graded-export-actions", () => ({ HandGradedExportActions: () => null }));
vi.mock("@/lib/env", async (orig) => ({ ...(await orig<typeof import("@/lib/env")>()), hasSupabaseConfig: () => true }));

const PAPER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

let authed: string | null = USER;
let owned = new Set<string>([PAPER]);
let files: { storage_path: string }[] = [];
let deleteError: { code?: string; message: string } | null = null;
const removed: string[][] = [];
const deletedPapers: string[] = [];

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getClaims: async () =>
        authed
          ? { data: { claims: { sub: authed } }, error: null }
          : { data: { claims: null }, error: { message: "none" } },
    },
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          removed.push(paths);
          return { data: [], error: null };
        },
      }),
    },
    from: (table: string) => {
      const f: Record<string, unknown> = {};
      let del = false;
      const b: Record<string, unknown> = {
        select: () => b,
        delete: () => {
          del = true;
          return b;
        },
        eq: (c: string, v: unknown) => {
          f[c] = v;
          return b;
        },
        maybeSingle: async () => ({
          data: table === "papers" && owned.has(String(f.id)) && f.user_id === authed ? { id: f.id, title: "My paper" } : null,
          error: null,
        }),
        then: (resolve: (v: unknown) => void) => {
          if (table === "papers" && del) {
            if (!deleteError) {
              deletedPapers.push(String(f.id));
              owned.delete(String(f.id));
            }
            return resolve({ data: null, error: deleteError });
          }
          if (table === "assignment_files") return resolve({ data: files, error: null });
          return resolve({ data: [], error: null });
        },
      };
      return b;
    },
  }),
}));

import { DELETE } from "@/app/api/papers/[paperId]/route";
import { Dashboard } from "@/components/app/dashboard";

const ctx = (id: string) => ({ params: Promise.resolve({ paperId: id }) });
const req = () => new Request("http://x/api/papers/p", { method: "DELETE" });

beforeEach(() => {
  authed = USER;
  owned = new Set([PAPER]);
  files = [];
  deleteError = null;
  removed.length = 0;
  deletedPapers.length = 0;
});

describe("DELETE /api/papers/[paperId]", () => {
  it("401 when signed out, 400 on a bad id, 404 for a paper that is not theirs", async () => {
    authed = null;
    expect((await DELETE(req(), ctx(PAPER))).status).toBe(401);
    authed = USER;
    expect((await DELETE(req(), ctx("nope"))).status).toBe(400);
    expect((await DELETE(req(), ctx(OTHER))).status).toBe(404);
    expect(deletedPapers).toEqual([]);
  });

  it("removes the stored assignment files, then deletes the paper", async () => {
    files = [{ storage_path: `${USER}/${PAPER}/a.pdf` }];
    const res = await DELETE(req(), ctx(PAPER));
    expect(res.status).toBe(200);
    expect(removed).toEqual([[`${USER}/${PAPER}/a.pdf`]]);
    expect(deletedPapers).toEqual([PAPER]);
  });

  it("answers 409 with a plain message when a payment record still points at the paper", async () => {
    deleteError = { code: "23503", message: "fk" };
    const res = await DELETE(req(), ctx(PAPER));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/payment/i);
  });
});

describe("dashboard delete option", () => {
  let host: HTMLDivElement;
  let root: Root;
  const fetchMock = vi.fn();
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const papers = [
    { id: PAPER, title: "Separate on Paper", current_stage: 1 },
    { id: OTHER, title: "Second paper", current_stage: 1 },
  ] as never;

  it("names the paper in a confirm step, and nothing is deleted until confirmed", async () => {
    act(() => root.render(createElement(Dashboard, { mode: "live", papers })));
    const btn = host.querySelector(`[data-delete-paper="${PAPER}"]`) as HTMLButtonElement;
    expect(btn).toBeTruthy();
    act(() => btn.click());
    const dialog = host.querySelector("[role='alertdialog']");
    expect(dialog?.textContent).toContain("Separate on Paper");
    expect(fetchMock).not.toHaveBeenCalled();
    const cancel = host.querySelector("[data-delete-cancel]") as HTMLButtonElement;
    act(() => cancel.click());
    expect(host.querySelector("[role='alertdialog']")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("confirming sends DELETE and drops the row", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) });
    act(() => root.render(createElement(Dashboard, { mode: "live", papers })));
    act(() => (host.querySelector(`[data-delete-paper="${PAPER}"]`) as HTMLButtonElement).click());
    await act(async () => {
      (host.querySelector("[data-delete-confirm]") as HTMLButtonElement).click();
    });
    expect(fetchMock).toHaveBeenCalledWith(`/api/papers/${PAPER}`, expect.objectContaining({ method: "DELETE" }));
    expect(host.querySelector(`[data-delete-paper="${PAPER}"]`)).toBeNull();
    expect(host.querySelector(`[data-delete-paper="${OTHER}"]`)).toBeTruthy();
  });

  it("shows the server message and keeps the row when delete fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: "Has a payment on record." }) });
    act(() => root.render(createElement(Dashboard, { mode: "live", papers })));
    act(() => (host.querySelector(`[data-delete-paper="${PAPER}"]`) as HTMLButtonElement).click());
    await act(async () => {
      (host.querySelector("[data-delete-confirm]") as HTMLButtonElement).click();
    });
    expect(host.textContent).toContain("Has a payment on record.");
    expect(host.querySelector(`[data-delete-paper="${PAPER}"]`)).toBeTruthy();
  });

  it("demo mode shows no delete option", () => {
    act(() => root.render(createElement(Dashboard, { mode: "demo" })));
    expect(host.querySelector("[data-delete-paper]")).toBeNull();
  });
});
