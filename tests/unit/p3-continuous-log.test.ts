import { describe, expect, it } from "vitest";
import { continuousLogFields, formatContinuousServerTiming } from "@/lib/coach/continuous-log";

describe("continuous turn timing and fallback log (intake plan PR 3)", () => {
  it("flags a scripted fallback reply and says why the model reply was missing", () => {
    const f = continuousLogFields({ usedFallback: true, retried: false, modelMs: 12010, calls: 1, promptChars: 19800, failure: "timeout" });
    expect(f).toEqual({ fallback: true, retry: false, modelMs: 12010, modelCalls: 1, promptChars: 19800, modelFailure: "timeout" });
  });
  it("a real model reply has fallback false and no failure", () => {
    const f = continuousLogFields({ usedFallback: false, retried: true, modelMs: 3100, calls: 2, promptChars: 7000, failure: null });
    expect(f.fallback).toBe(false);
    expect(f.retry).toBe(true);
    expect(f.modelFailure).toBeNull();
  });
  it("Server-Timing line has model and prompt size", () => {
    expect(formatContinuousServerTiming({ authMs: 40, loadMs: 300, modelMs: 2500.4, totalMs: 3300 })).toBe(
      "auth;dur=40, load;dur=300, model;dur=2500, total;dur=3300",
    );
  });
});
