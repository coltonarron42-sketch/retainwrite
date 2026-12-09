import { describe, expect, it, vi } from "vitest";
import { fetchDraftCitationCoach } from "@/lib/drafting/draft-citation-coach-fetch";

describe("fetchDraftCitationCoach", () => {
  it("calls citation-coach after commit when focusSection editing is active", async () => {
    // focusSection path: drafting-stage still invokes the coach after a successful persist
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: "Consider citing that source." }), { status: 200 }),
    ) as typeof fetch;
    const onMessage = vi.fn();
    fetchDraftCitationCoach({
      paperId: "00000000-0000-4000-8000-000000000001",
      sectionKey: "body1",
      sentence: "One trial found no difference in suicide rates between placebo and drug.",
      onMessage,
      fetchImpl,
    });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    const mocked = vi.mocked(fetchImpl);
    const [url, init] = mocked.mock.calls[0]!;
    expect(String(url)).toContain("/draft/citation-coach");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body)) as { sectionKey: string; sentence: string };
    expect(body.sectionKey).toBe("body1");
    expect(body.sentence).toMatch(/suicide rates/i);
    await vi.waitFor(() => expect(onMessage).toHaveBeenCalledWith("Consider citing that source."));
  });
});