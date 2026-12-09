import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coachDisplayTitleForReading } from "@/lib/coaching/citation-coaching";
import { buildCitationCoachingFlags } from "@/lib/flow-checks/citation-coaching-flags";
import type { LocatedSentence } from "@/lib/flow-checks/types";

describe("QA n=150 P3 polish", () => {
  it("keeps trailing question marks in coach display titles", () => {
    const title = coachDisplayTitleForReading({ title: "Should schools start later?" });
    expect(title).toBe("Should schools start later?");
    expect(title.endsWith(".")).toBe(false);
  });

  it("does not emit duplicate citation_claim flags for the same sentence", () => {
    const sentence = "One large depression study found no difference in suicide rates.";
    const rows: LocatedSentence[] = [
      {
        globalIndex: 0,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 0,
        text: sentence,
      },
      {
        globalIndex: 1,
        sectionKey: "body1",
        sectionTitle: "Body",
        sectionKind: "body",
        sentenceIndex: 1,
        text: sentence,
      },
    ];
    const flags = buildCitationCoachingFlags({
      sentences: rows,
      paperText: rows.map((r) => r.text).join(" "),
      readings: [{ title: "Ethics Article", author: "A. Author", year: "2020" }],
      sourceTexts: new Map([["Ethics Article", `${sentence} More detail in the ethics article about depression studies.`]]),
      citationStyle: "APA 7",
      requirements: null,
    });
    const claims = flags.filter((f) => f.type === "citation_claim" && !f.id.startsWith("citation_claim:section:"));
    expect(claims.length).toBeLessThanOrEqual(1);
  });

  it("clears drafting citation nudge when the next sentence starts in the draft box", () => {
    const stage = readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8");
    expect(stage).toMatch(/if \(!citationNudge \|\| !draft\.trim\(\)\) return/);
    expect(stage).toMatch(/setCitationNudge\(null\)[\s\S]*setCitationCoachTarget\(null\)/);
  });

  it("hides per-source upload buttons for readable_full entries", () => {
    const ui = readFileSync("lib/intake/source-check-copy.ts", "utf8");
    expect(ui).toContain('status !== "readable_full"');
    const confirm = readFileSync("components/stages/stage1/pau-pau-confirm.tsx", "utf8");
    expect(confirm).toContain("pickStrongerIntakeSourceCheckEntry");
  });
});