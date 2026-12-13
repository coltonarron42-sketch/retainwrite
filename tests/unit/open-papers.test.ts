import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openMyPapers } from "@/lib/stages/open-papers";

describe("last lock opens My Papers without waiting on the save", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("redirects after ready is persisted, before the full save settles", async () => {
    let pushed = false;
    let opened = false;
    let ready = false;
    let settled = false;
    const pending = new Promise<boolean>(() => {});
    openMyPapers({
      beforePush: async () => {
        ready = true;
      },
      save: () =>
        pending.then((ok) => {
          settled = true;
          return ok;
        }),
      push: () => {
        pushed = true;
      },
      opening: () => {
        opened = true;
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(opened).toBe(true);
    expect(ready).toBe(true);
    expect(pushed).toBe(true);
    expect(settled).toBe(false);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("Opening My Papers");
    expect(loop).toContain("openMyPapers");
    const body = loop.slice(loop.indexOf("async function continueAfterLogic"), loop.indexOf("function continueProductStage"));
    const open = body.indexOf("openMyPapers({");
    const papers = body.slice(open, body.indexOf("});", open) + 3);
    expect(papers).not.toContain('router.push("/app")');
    expect(papers).toContain("enterDraftingInChat()");
    expect(papers).toContain("beforePush:");
    expect(papers).toContain("readyResume");
  });

  it("retries a failed save in the background", async () => {
    vi.useFakeTimers();
    let calls = 0;
    openMyPapers({
      save: () => Promise.resolve(++calls >= 2),
      push: () => undefined,
      opening: () => undefined,
    });
    await Promise.resolve();
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toBe(2);
  });
});
