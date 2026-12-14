// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

// P3 (QA on #285): opening /app/papers/new made the header ask for /api/papers/new/document,
// which the document route rejects with 400 because "new" is not a paper id.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let pathname = "/app/papers/new";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

const calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  calls.push(String(input));
  return new Response(JSON.stringify({ error: "Invalid paper id" }), { status: 400 });
}) as typeof fetch;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function renderHeader(path: string) {
  pathname = path;
  calls.length = 0;
  const { PaperSessionHeader } = await import("@/components/app/paper-session-header");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(PaperSessionHeader, { nav: null }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
});

describe("P3: the new-paper page does not ask for a document that has no paper yet", () => {
  it("makes no /api/papers/new/document request on /app/papers/new", async () => {
    await renderHeader("/app/papers/new");
    expect(calls.filter((u) => u.includes("/api/papers/new/"))).toEqual([]);
    expect(host!.textContent).toContain("New paper");
  });

  it("still loads the document for a real paper id", async () => {
    await renderHeader("/app/papers/6a6a0000-1111-4111-8111-111111111111/chat");
    expect(calls.some((u) => u.includes("/api/papers/6a6a0000-1111-4111-8111-111111111111/document"))).toBe(true);
  });
});

void realFetch;
