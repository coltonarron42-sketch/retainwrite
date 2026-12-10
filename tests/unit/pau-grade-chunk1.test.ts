import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractedField, emptyRequirements } from "@/lib/assignment/schema";
import {
  buildCriterionAssessment,
  criterionNamesAffectedBySections,
} from "@/lib/pau-grade/criterion-assessment";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import { letterGradeForPercent, parseLetterGradeScale } from "@/lib/pau-grade/letter-scale";
import { openSectionTitles } from "@/lib/pau-grade/open-sections";
import { PAU_GRADE_UNCHANGED_MESSAGE } from "@/lib/pau-grade/regrade-messages";
import { weightedTotalPercent } from "@/lib/pau-grade/weighted-total";
import type { PauGradeCriterionResult, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";

describe("Pau grade chunk 1 — weighted totals", () => {
  it("computes instructor-weighted totals", () => {
    expect(
      weightedTotalPercent([
        { scorePercent: 100, weight: 40 },
        { scorePercent: 50, weight: 60 },
      ]),
    ).toBe(70);
    expect(
      weightedTotalPercent([
        { scorePercent: 80, weight: 1 },
        { scorePercent: 60, weight: 1 },
        { scorePercent: 100, weight: 2 },
      ]),
    ).toBe(85);
  });

  it("builds rubric criterion rows with weighted roll-up", () => {
    const requirements = emptyRequirements();
    requirements.rubricCriteria = extractedField(
      [
        { name: "Thesis", weight: 50, notes: "Clear claim" },
        { name: "Evidence", weight: 50, notes: "Supports claim" },
      ],
      0.9,
    );
    const { criteria, totalPercent } = buildCriterionAssessment({
      requirements,
      sections: [
        { key: "intro", title: "Intro", status: "confirmed" },
        { key: "body1", title: "Body", status: "confirmed" },
      ],
      sectionResults: [
        {
          sectionKey: "intro",
          title: "Intro",
          scorePercent: 100,
          note: "Strong thesis.",
          meetsBar: true,
        },
        {
          sectionKey: "body1",
          title: "Body",
          scorePercent: 60,
          note: "Needs evidence.",
          meetsBar: false,
        },
      ],
      openSectionTitles: [],
    });
    expect(criteria).toHaveLength(2);
    expect(criteria[0]!.name).toBe("Thesis");
    expect(criteria[1]!.name).toBe("Evidence");
    expect(totalPercent).toBe(
      weightedTotalPercent(criteria.map((row) => ({ scorePercent: row.scorePercent, weight: row.weight }))),
    );
  });
});

describe("Pau grade chunk 1 — letter scale", () => {
  it("does not emit a letter without an assignment scale", () => {
    expect(letterGradeForPercent(92, null)).toBeNull();
    expect(parseLetterGradeScale(["Write five pages."])).toBeNull();
  });

  it("maps percent to letter when a scale is stated", () => {
    const bands = parseLetterGradeScale(["Grading: A: 90-100, B: 80-89, C: 70-79"]);
    expect(bands).not.toBeNull();
    expect(letterGradeForPercent(92, bands)).toBe("A");
    expect(letterGradeForPercent(84, bands)).toBe("B");
  });
});

describe("Pau grade chunk 1 — incomplete paper", () => {
  it("names open sections", () => {
    const titles = openSectionTitles(
      [
        { key: "intro", title: "Introduction", status: "confirmed" },
        { key: "body1", title: "Body one", status: "confirmed" },
        { key: "body2", title: "Body two", status: "skipped" },
      ],
      { intro: "Hello.", body1: "" },
    );
    expect(titles).toContain("Body one");
    expect(titles).toContain("Body two");
  });
});

describe("Pau grade chunk 1 — regrade messaging", () => {
  it("uses the unchanged copy required by scope", () => {
    expect(PAU_GRADE_UNCHANGED_MESSAGE).toBe("Nothing has changed since your last grade");
    const route = readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8");
    expect(route).toContain("PAU_GRADE_UNCHANGED_MESSAGE");
    expect(route).toContain("unchanged: true");
  });
});

describe("Pau grade chunk 1 — affected-only rescoring", () => {
  const gradeSections = [
    { key: "intro", title: "Intro", kind: "intro", status: "confirmed" as const },
    { key: "body1", title: "Body", kind: "body", status: "confirmed" as const },
  ];

  const criteria: PauGradeCriterionResult[] = [
    {
      name: "Thesis",
      weight: 50,
      scorePercent: 90,
      works: "w",
      missing: "m",
      where: "intro",
      why: "y",
      sectionKeys: ["intro"],
    },
    {
      name: "Evidence",
      weight: 50,
      scorePercent: 70,
      works: "w2",
      missing: "m2",
      where: "body1",
      why: "y2",
      sectionKeys: ["body1"],
    },
  ];

  it("lists only criteria tied to changed sections", () => {
    expect(criterionNamesAffectedBySections(criteria, ["body1"])).toEqual(["Evidence"]);
    expect(criterionNamesAffectedBySections(criteria, ["intro"])).toEqual(["Thesis"]);
  });

  it("merge keeps untouched criterion scores when only one section changes", () => {
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 80,
      reasoning: "r",
      basis: "rubric",
      criteria,
      sections: [
        { sectionKey: "intro", title: "Intro", scorePercent: 90, note: "ok", meetsBar: true },
        { sectionKey: "body1", title: "Body", scorePercent: 70, note: "old", meetsBar: false },
      ],
      sectionHashes: sectionTextHashes(gradeSections, { intro: "a", body1: "b" }),
    };
    const requirements = emptyRequirements();
    requirements.rubricCriteria = extractedField(
      [
        { name: "Thesis", weight: 50 },
        { name: "Evidence", weight: 50 },
      ],
      0.9,
    );
    const merged = mergeIncrementalPauGrade({
      prior,
      scoredSections: [
        { sectionKey: "body1", title: "Body", scorePercent: 95, note: "better", meetsBar: true },
      ],
      changedSectionKeys: ["body1"],
      currentHashes: sectionTextHashes(gradeSections, { intro: "a", body1: "b-new" }),
      sectionMeta: gradeSections,
      drafts: { intro: "a", body1: "b-new" },
      requirements,
    });
    const thesis = merged.criteria?.find((row) => row.name === "Thesis");
    const evidence = merged.criteria?.find((row) => row.name === "Evidence");
    expect(thesis?.scorePercent).toBe(90);
    expect(evidence?.scorePercent).not.toBe(70);
    expect(merged.totalPercent).toBe(
      weightedTotalPercent(
        (merged.criteria ?? []).map((row) => ({ scorePercent: row.scorePercent, weight: row.weight })),
      ),
    );
  });
});