/** Last lock with nothing left to recap: save once, then open My Papers without waiting. */

export async function retryPapersSave(run: () => Promise<boolean>): Promise<void> {
  for (let wait = 400; wait <= 1600; wait *= 2) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    if (await run()) return;
  }
}

/**
 * Show Opening My Papers, fire one save, and redirect immediately.
 * A failed save retries in the background. A slow save does not hold the redirect.
 */
export function openMyPapers(input: { save: () => Promise<boolean>; push: () => void; opening: () => void }): void {
  input.opening();
  const run = input.save;
  void run().then((ok) => {
    if (!ok) void retryPapersSave(run);
  });
  input.push();
}
