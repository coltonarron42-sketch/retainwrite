import { describe, expect, it } from "vitest";
import { resolveRoadmapEdit, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

const current: RoadmapRow[] = [
  { key: "intro", title: "Setting the Stage", job: "This section opens the paper and says what it will argue.", estimate: null },
  { key: "work", title: "Putting People to Work", job: "This part traces how public works grew federal power.", estimate: null },
  { key: "end", title: "Lasting Legacy", job: "This section closes the paper by pulling the argument together and saying why it matters.", estimate: null },
];

describe("QA #181 rename a title that contains to", () => {
  it("renames Putting People to Work and keeps the typed casing", () => {
    const next = resolveRoadmapEdit(current, "Rename Putting People to Work to The Dust Bowl Migration");
    expect(next?.map((row) => row.title)).toEqual(["Setting the Stage", "The Dust Bowl Migration", "Lasting Legacy"]);
    expect(next?.map((row) => row.key)).toEqual(["intro", "work", "end"]);
    expect(next?.[1]?.title).toBe("The Dust Bowl Migration");
  });

  it("matches the title case-insensitively and keeps the new title's casing", () => {
    const next = resolveRoadmapEdit(current, "rename putting people to work to the dust bowl migration");
    expect(next?.[1]?.title).toBe("the dust bowl migration");
  });

  it("still renames a title that does not contain to", () => {
    const fromDust = [
      { ...current[0]! },
      { ...current[1]!, title: "The Dust Bowl Migration" },
      { ...current[2]! },
    ];
    expect(resolveRoadmapEdit(fromDust, "Rename The Dust Bowl Migration to Putting People to Work")?.[1]?.title).toBe(
      "Putting People to Work",
    );
  });

  it("leaves the list alone when the old title is not on the roadmap", () => {
    const next = resolveRoadmapEdit(current, "Rename Putting People to Nowhere");
    expect(next?.map((row) => row.title)).toEqual(current.map((row) => row.title));
  });
});
