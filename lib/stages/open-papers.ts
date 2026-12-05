/** Last lock with nothing left to recap: save once, then open My Papers without waiting. */

export async function retryPapersSave(run: () => Promise<boolean>): Promise<void> {
  for (let wait = 400; wait <= 1600; wait *= 2) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (await run()) return;
  }
}

/**
 * Show Opening My Papers, then redirect as soon as {@link beforePush} finishes (when set).
 * The full session save runs after redirect; a failed save retries in the background.
 */
export function openMyPapers(input: {
  save: () => Promise<boolean>;
  push: () => void;
  opening: () => void;
  /** When set, awaited before redirect so My Papers shows Ready without a reload. */
  beforePush?: () => Promise<unknown>;
}): void {
  input.opening();
  const run = input.save;
  void (async () => {
    try {
      await input.beforePush?.();
    } finally {
      input.push();
    }
    const ok = await run();
    if (!ok) void retryPapersSave(run);
  })();
}
