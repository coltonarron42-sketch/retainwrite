/**
 * "Rename X as Y" renames. An unmatched rename names the sections instead of
 * clearing the box with no reply.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renameByKnownTitle, renameMissReply, resolveRoadmapEdit, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

const rows: RoadmapRow[] = [
  { key: "people", title: "Putting People to Work", job: "Show the WPA.", estimate: null },
  { key: "end", title: "Lasting Legacy", job: "Close the paper.", estimate: null },
];

describe("rename as, and a miss that names the sections", () => {
  it("renames with as, and still renames a title that contains to", () => {
    const renamed = renameByKnownTitle("Rename Putting People to Work as The Dust Bowl Migration", rows);
    expect(renamed?.map((row) => row.title)).toEqual(["The Dust Bowl Migration", "Lasting Legacy"]);
    const withTo = renameByKnownTitle("Rename Putting People to Work to The Dust Bowl Migration", rows);
    expect(withTo?.map((row) => row.title)).toEqual(["The Dust Bowl Migration", "Lasting Legacy"]);
  });

  it("names the current titles when the old title is not on the roadmap", () => {
    const said = "Rename Chapter Nine to Something";
    expect(renameByKnownTitle(said, rows)).toBeNull();
    expect(resolveRoadmapEdit(rows, said)?.map((row) => row.title)).toEqual(["Putting People to Work", "Lasting Legacy"]);
    expect(renameMissReply(said, rows)).toBe(
      "I couldn't find that section. The sections now are Putting People to Work, Lasting Legacy.",
    );
    expect(renameMissReply("Rename Putting People to Work as The Dust Bowl Migration", rows)).toBeNull();
  });

  it("shows that reply before the box is cleared", () => {
    const ui = readFileSync("components/stages/loop/stage2-roadmap.tsx", "utf8");
    const adjust = ui.slice(ui.indexOf("function adjust"), ui.indexOf("return ("));
    expect(adjust.indexOf("renameMissReply")).toBeLessThan(adjust.indexOf("applyEdit"));
    expect(adjust).toContain("setNote(miss)");
    expect(adjust).toContain("return;");
  });
});
