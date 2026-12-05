import { describe, expect, it } from "vitest";
import { adjustRoadmap } from "@/lib/stages/stage2-roadmap";

describe("adjustRoadmap Oxford comma lists (#237, #196)", () => {
  it("strips a leading and from the last item in an Oxford-comma list", () => {
    const titles = adjustRoadmap("Introduction, Servant Leadership, and Conclusion", [])?.map((row) => row.title);
    expect(titles).toEqual(["Introduction", "Servant Leadership", "Conclusion"]);
  });

  it("keeps Relief and the WPA as one title when and is inside the phrase", () => {
    const titles = adjustRoadmap("Introduction, Relief and the WPA, and Conclusion", [])?.map((row) => row.title);
    expect(titles).toEqual(["Introduction", "Relief and the WPA", "Conclusion"]);
    expect(adjustRoadmap("Relief and the WPA", [])?.[0]?.title).toBe("Relief and the WPA");
  });
});