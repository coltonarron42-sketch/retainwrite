import { describe, expect, it } from "vitest";
import { generateSectionJob, jobAfterMissedModel } from "@/lib/coaching/section-job-model";
import { sectionJob } from "@/lib/stage1/assignment-sections";

const OLD = "This section shows how public works programs enlarged federal authority over labor.";
const GENERIC = "This part takes one piece of the argument and shows how it supports the point.";

describe("rename job line when the model misses", () => {
  it("a renamed custom title does not keep its model line through the role fallback", () => {
    expect(
      sectionJob({
        title: "Putting People to Work",
        previousTitle: "Relief and the WPA",
        previousJob: OLD,
        place: "middle",
      }),
    ).toBe(GENERIC);
  });

  it("keeps the previous model line instead of the generic part fallback", () => {
    const kept = jobAfterMissedModel({
      title: "Putting People to Work",
      previousTitle: "Relief and the WPA",
      previousJob: OLD,
      place: "middle",
    });
    expect(kept).toBe(OLD);
    expect(kept).not.toBe(GENERIC);
  });

  it("uses the role line only when there was no model line to keep", () => {
    expect(jobAfterMissedModel({ title: "Putting People to Work", place: "middle" })).toBe(GENERIC);
  });

  it("retries a miss once, then keeps the old model line", async () => {
    let calls = 0;
    const job = await generateSectionJob(
      {
        title: "Putting People to Work",
        previousTitle: "Relief and the WPA",
        previousJob: OLD,
        place: "middle",
      },
      async () => {
        calls += 1;
        return null;
      },
    );
    expect(calls).toBe(2);
    expect(job).toBe(OLD);
  });

  it("uses a model line that arrives on the retry", async () => {
    const fresh = "This section shows how the work programs support the argument.";
    let calls = 0;
    const job = await generateSectionJob(
      {
        title: "Putting People to Work",
        previousJob: OLD,
        place: "middle",
      },
      async () => {
        calls += 1;
        return calls === 1 ? null : fresh;
      },
    );
    expect(calls).toBe(2);
    expect(job).toBe(fresh);
  });
});
