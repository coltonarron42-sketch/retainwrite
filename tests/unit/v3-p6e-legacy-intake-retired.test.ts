// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useIntakePastLines } from "@/components/chat/history-drawer";
import * as pastChatModule from "@/lib/chat/past-chat";
import * as sparkModule from "@/lib/stage1/spark";

const ROOT = process.cwd();
const readSource = (relPath: string) => readFileSync(join(ROOT, relPath), "utf8");

function collectSourceFiles(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx|js|jsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx|js|jsx)$/.test(name)) {
      out.push(relative(ROOT, full).split("\\").join("/"));
    }
  }
}

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function PastLinesHarness({ paperId }: { paperId: string }) {
  const lines = useIntakePastLines(paperId, true);
  return createElement("div", { "data-past-count": String(lines.length) });
}

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  if (host) {
    host.remove();
    host = null;
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Phase 6e: retired legacy intake routes and gate symbols", () => {
  it("deletes dead intake spark, next-question, and answers routes from disk and source tree", () => {
    const retiredRoutes = [
      "app/api/papers/[paperId]/intake/spark/route.ts",
      "app/api/papers/[paperId]/intake/next-question/route.ts",
      "app/api/papers/[paperId]/intake/answers/route.ts",
    ];
    for (const relPath of retiredRoutes) {
      expect(existsSync(join(ROOT, relPath)), relPath).toBe(false);
    }

    const sourceFiles: string[] = [];
    for (const dir of ["app", "components", "lib"]) {
      collectSourceFiles(join(ROOT, dir), sourceFiles);
    }
    const callers = sourceFiles.filter((rel) => {
      const src = readSource(rel);
      return /\/intake\/(?:spark|next-question|answers)\b/.test(src);
    });
    expect(callers).toEqual([]);
  });

  it("removes SHORT_GATE_LINE, GATE_SAID_REPLY, and dead intake fetches from assignment-intake.tsx", () => {
    const src = readSource("components/stages/stage1/assignment-intake.tsx");
    expect(src).not.toContain("SHORT_GATE_LINE");
    expect(src).not.toContain("GATE_SAID_REPLY");
    expect(src).not.toContain("/intake/next-question");
    expect(src).not.toContain("/intake/answers");
    expect(src).toContain("/intake/complete");
    expect(src).toContain("/autosave");
  });

  it("removes /intake/answers fallback from history-drawer.tsx and fetches only /autosave at runtime", async () => {
    const src = readSource("components/chat/history-drawer.tsx");
    expect(src).not.toContain("/intake/answers");
    expect(src).not.toContain("intakeAnswersToPastLines");
    expect(src).not.toContain("IntakeAnswerRecord");

    const fetchSpy = vi.fn(async (url: string | URL) => {
      void url;
      return {
        ok: true,
        json: async () => ({ drafts: [] }),
      };
    });
    vi.stubGlobal("fetch", fetchSpy);

    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);

    await act(async () => {
      root!.render(createElement(PastLinesHarness, { paperId: "00000000-0000-4000-8000-000000000001" }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const requestedUrls = fetchSpy.mock.calls.map((call) => String(call[0]));
    expect(requestedUrls).toEqual(["/api/papers/00000000-0000-4000-8000-000000000001/autosave"]);
    expect(requestedUrls.some((url) => url.includes("/intake/answers"))).toBe(false);
    expect(host.querySelector('[data-past-count="0"]')).not.toBeNull();
  });

  it("un-exports IntakeAnswerRecord in lib/chat/past-chat.ts and removes dead sparkUserPrompt in lib/stage1/spark.ts", () => {
    const pastChatSrc = readSource("lib/chat/past-chat.ts");
    expect(pastChatSrc).not.toMatch(/export\s+type\s+IntakeAnswerRecord\b/);
    expect(typeof pastChatModule.intakeAnswersToPastLines).toBe("function");

    const sparkSrc = readSource("lib/stage1/spark.ts");
    expect(sparkSrc).not.toContain("sparkUserPrompt");
    expect("sparkUserPrompt" in sparkModule).toBe(false);
    expect(typeof sparkModule.validateSparkQuestions).toBe("function");
    expect(typeof sparkModule.SPARK_OFFER).toBe("string");
    expect(typeof sparkModule.SPARK_SYSTEM).toBe("string");
  });
});
