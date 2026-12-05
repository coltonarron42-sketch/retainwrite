import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openMyPapers } from "@/lib/stages/open-papers";

describe("last lock opens My Papers without waiting on the save", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("redirects while persistField is still pending", async () => {
    let pushed = false;
    let opened = false;
    let settled = false;
    const pending = new Promise<boolean>(() => {});
    openMyPapers({
      save: () => pending.then((ok) => {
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
    expect(opened).toBe(true);
    expect(pushed).toBe(true);
    expect(settled).toBe(false);
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    expect(loop).toContain("Opening My Papers");
    expect(loop).toContain("openMyPapers");
    const body = loop.slice(loop.indexOf("async function continueAfterLogic"), loop.indexOf("function continueProductStage"));
    const start = body.indexOf("if (save.openPapers");
    const papers = body.slice(start, body.indexOf("if (persist)", start));
    expect(papers).toContain('router.push("/app")');
    expect(papers).not.toContain("await persistField");
    expect(papers).toContain("save.resume ?? exit.resume");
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
