import { describe, expect, it } from "vitest";
import { pdfjsStandardFontDir } from "@/lib/papers/pdf-extract-server";

describe("pdfjsStandardFontDir", () => {
  it("returns a string path and never throws", () => {
    let dir: string | null = null;
    expect(() => {
      dir = pdfjsStandardFontDir();
    }).not.toThrow();
    expect(dir === null || typeof dir === "string").toBe(true);
    if (dir) expect(dir).toContain("standard_fonts");
  });
});