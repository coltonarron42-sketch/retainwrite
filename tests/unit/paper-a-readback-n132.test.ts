import { describe, expect, it } from "vitest";
import { parseApaReferenceLine, readbackReadingPhrase } from "@/lib/stage1/readback-reading-label";

describe("QA n=132 paper A read-back", () => {
  it("parses APA reference lines from production wording", () => {
    const parsed = parseApaReferenceLine(
      "Cadesky, E. (2001). Are placebo-controlled studies ethical in psychiatric research?",
    );
    expect(parsed?.title).toMatch(/placebo-controlled studies/i);
    expect(readbackReadingPhrase("the assigned reading: Glaros, A.G. (2001). A Comment on La Vaque and Rossiter")).toBe(
      "A Comment on La Vaque and Rossiter (Glaros, 2001)",
    );
  });
});