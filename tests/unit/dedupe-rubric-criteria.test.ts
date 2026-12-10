import { describe, expect, it } from "vitest";
import { emptyRequirements, extractedField } from "@/lib/assignment/schema";
import {
  dedupeCriteriaByNameForDisplay,
  dedupeCriteriaToRubricOrder,
} from "@/lib/pau-grade/dedupe-rubric-criteria";
import { enrichPauGradeSnapshot } from "@/lib/pau-grade/enrich-snapshot";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";

const rubricNames = ["Thesis", "Evidence", "Organization", "Mechanics"];

function inflatedCriteria(): PauGradeCriterionResult[] {
  const rows: PauGradeCriterionResult[] = [];
  for (const section of ["intro", "body1", "body2"]) {
    for (const name of rubricNames) {
      rows.push({
        name,
        weight: 25,
        scorePercent: 70,
        works: "ok",
        missing: "gap",
        where: section,
        why: "why",
        sectionKeys: [section],
      });
    }
  }
  return rows;
}

describe("dedupe rubric criteria (#366)", () => {
  it("collapses section×criterion inflation to four rubric rows in rubric order", () => {
    const requirements = emptyRequirements();
    requirements.rubricCriteria = extractedField(
      rubricNames.map((name) => ({ name, weight: 25, notes: "" })),
      0.9,
    );
    const deduped = dedupeCriteriaToRubricOrder(inflatedCriteria(), requirements);
    expect(deduped?.map((row) => row.name)).toEqual(rubricNames);
    expect(dedupeCriteriaByNameForDisplay(inflatedCriteria())).toHaveLength(4);
  });

  it("enrich applies rubric dedupe on a three-section paper", () => {
    const requirements = emptyRequirements();
    requirements.rubricCriteria = extractedField(
      rubricNames.map((name) => ({ name, weight: 25, notes: "" })),
      0.9,
    );
    const snapshot: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 72,
      reasoning: "ok",
      basis: "rubric",
      sections: [
        { sectionKey: "intro", title: "Introduction", scorePercent: 70, note: "n", meetsBar: false },
        { sectionKey: "body1", title: "Body 1", scorePercent: 75, note: "n", meetsBar: false },
        { sectionKey: "body2", title: "Body 2", scorePercent: 72, note: "n", meetsBar: false },
      ],
      criteria: inflatedCriteria(),
    };
    const enriched = enrichPauGradeSnapshot({
      snapshot,
      requirements,
      sections: [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body 1", status: "confirmed" },
        { key: "body2", title: "Body 2", status: "confirmed" },
      ],
      drafts: { intro: "a", body1: "b", body2: "c" },
    });
    expect(enriched.criteria?.map((row) => row.name)).toEqual(rubricNames);
  });
});