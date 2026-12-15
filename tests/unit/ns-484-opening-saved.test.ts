import { describe, expect, it, vi } from "vitest";

const mockGrokChatJson = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/ai/grok", () => ({
  MODEL_FAST: "grok-fast-test",
  grokChatJson: (...args: unknown[]) => mockGrokChatJson(...args),
  hasGrokKey: () => true,
}));

import { emptyRequirements } from "@/lib/assignment/schema";
import { generateIntakeOpening } from "@/lib/server/paper-context/intake-opening";
import { buildContinuousCoachSystem, buildContinuousCaptureSystem } from "@/lib/coach/continuous-turn";

describe("#484: the opening knows where the paper starts", () => {
  it("tells the opening call the Skeleton order and that the introduction holds the thesis, and drops the one-question template", async () => {
    mockGrokChatJson.mockResolvedValueOnce({
      ok: true,
      model: "grok-fast-test",
      text: JSON.stringify({ openingMessage: "I read your assignment. What is the main argument you want to make?", provisionalTitle: "Cars", ask: "Argue.", mustInclude: [], graded: [] }),
    });
    await generateIntakeOpening({
      requirements: emptyRequirements(),
      rawText: "Should cities ban cars downtown?",
      outlineSections: [
        { id: "intro", title: "Introduction", role: "intro" },
        { id: "body-1", title: "Body paragraph 1", role: "body" },
        { id: "conclusion", title: "Conclusion", role: "conclusion" },
      ],
    });
    const call = mockGrokChatJson.mock.calls.at(-1)![0] as { user: string };
    expect(call.user).toMatch(/in the paper's order/);
    expect(call.user).toMatch(/Where the paper starts: Introduction \(the introduction is where the student's thesis goes\)/);
    expect(call.user).not.toMatch(/ending with ONE/);
  });
});

describe("#475 regression: Pau knows the newest message is saved after she answers", () => {
  it("says the newest message is saved once she has answered it, so the student never pastes it", () => {
    const sys = buildContinuousCoachSystem();
    expect(sys).toMatch(/including their newest message, is saved once you have answered/);
    expect(sys).toMatch(/never have to add or paste it themselves/);
  });
  it("bookkeeping knows a fresh paper's first claim is usually the thesis in the introduction", () => {
    expect(buildContinuousCaptureSystem()).toMatch(/first claim is usually their thesis, which belongs in the introduction/);
  });
});
