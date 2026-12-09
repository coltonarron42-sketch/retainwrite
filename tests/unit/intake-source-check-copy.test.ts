import { describe, expect, it } from "vitest";
import { intakeSourceCheckParas } from "@/lib/intake/source-check-copy";
import type { IntakeSourceCheckEntry } from "@/lib/intake/source-check-types";

const base = (row: Partial<IntakeSourceCheckEntry> & Pick<IntakeSourceCheckEntry, "status" | "url">): IntakeSourceCheckEntry => ({
  status: row.status,
  url: row.url,
  via: "direct",
  charCount: 500,
  cacheTitle: row.cacheTitle ?? "pubmed.ncbi.nlm.nih.gov/99",
  checkedAt: new Date().toISOString(),
});

describe("intake source check copy", () => {
  it("uses quoted plain text without markdown bold", () => {
    const paras = intakeSourceCheckParas([
      base({
        status: "readable_full",
        url: "https://pubmed.ncbi.nlm.nih.gov/1/",
        cacheTitle: "Placebo ethics in trials",
      }),
      base({
        status: "abstract_only",
        url: "https://pubmed.ncbi.nlm.nih.gov/2/",
        cacheTitle: "Antidepressant safety review",
      }),
    ]);
    const joined = paras.join("\n");
    expect(joined).not.toContain("**");
    expect(joined).toContain('"Placebo ethics in trials"');
    expect(joined).toContain('"Antidepressant safety review"');
  });
});