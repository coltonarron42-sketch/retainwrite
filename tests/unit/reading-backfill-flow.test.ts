import { describe, expect, it } from "vitest";
import { backfillReadingsFromContext } from "@/lib/flow-checks/reading-backfill";

describe("title-only reading backfill", () => {
  it("fills author and year from assignment text literals", () => {
    const assignment =
      'Read "Civil Disobedience" by Henry David Thoreau, 1849, and "Letter from Birmingham Jail" by Martin Luther King Jr., 1963.';
    const out = backfillReadingsFromContext({
      readings: [{ title: "Civil Disobedience" }, { title: "Letter from Birmingham Jail" }],
      assignmentText: assignment,
    });
    expect(out[0]?.author).toMatch(/Thoreau/);
    expect(out[0]?.year).toBe("1849");
    expect(out[1]?.author).toMatch(/King/);
    expect(out[1]?.year).toBe("1963");
  });
});