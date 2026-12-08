import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planFlowChecksOpen } from "@/lib/flow-checks/open-plan";
import { textMatchesCoachingExample, normalizeExampleMatchText } from "@/lib/flow-checks/example-paste-guard";
import { finalizePauGradeSnapshot } from "@/lib/pau-grade/finalize-snapshot";
import { PAU_GRADER_VERSION, snapshotNeedsFullRegrade } from "@/lib/pau-grade/grader-version";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { coachingExampleStringsFromSection } from "@/lib/papers/coaching-example-harvest";
import { pauGradeExamplesFromHistory } from "@/lib/papers/coaching-paste-blocklist";

const legacyExample =
  "Imagine describing one senior citizen's story of finding community at a weekly chess club in the park.";

describe("QA paste guard, grader version, flow open", () => {
  it("#265 harvests pre-#268 snapshot hint field and matches pasted text", () => {
    const legacySection = {
      sectionKey: "body1",
      title: "Body",
      scorePercent: 40,
      note: "n",
      meetsBar: false,
      improvementHint: {
        structureNote: "Support belongs with the claim.",
        leadIn: "Consider how we could write it like this:",
        hint: legacyExample,
        exampleProtected: false,
      },
    };
    expect(coachingExampleStringsFromSection(legacySection)).toContain(legacyExample);
    const history: PauGradeHistory = {
      v: 1,
      snapshots: [{ v: 1, at: 1, totalPercent: 40, reasoning: "r", basis: "student_goals", sections: [legacySection as never] }],
    };
    const blocklist = pauGradeExamplesFromHistory(history);
    expect(blocklist).toContain(legacyExample);
    const pasted = legacyExample.replace("park.", "park…");
    expect(normalizeExampleMatchText(pasted)).toContain("park");
    expect(textMatchesCoachingExample(pasted, blocklist)).toBe(true);
    expect(readFileSync("components/stages/drafting/drafting-stage.tsx", "utf8")).toContain("coaching-examples");
    expect(readFileSync("lib/papers/use-draft-save.ts", "utf8")).toContain("allowPersist");
  });

  it("#266 graderVersion bump forces full regrade path and finalize dedupes", () => {
    expect(snapshotNeedsFullRegrade(1)).toBe(true);
    expect(snapshotNeedsFullRegrade(PAU_GRADER_VERSION)).toBe(false);
    const stale: PauGradeSnapshot = {
      v: 1,
      at: 1,
      graderVersion: 1,
      totalPercent: 50,
      reasoning: "The intro lacks a hook.",
      basis: "student_goals",
      sectionHashes: { body1: "a", intro: "b" },
      sections: [
        { sectionKey: "body1", title: "B1", scorePercent: 50, note: "n", meetsBar: false, improvementHint: { structureNote: "s", leadIn: "l", exampleSentence: "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.", exampleProtected: false } },
        { sectionKey: "intro", title: "I", scorePercent: 0, note: "empty", meetsBar: false, improvementHint: { structureNote: "s", leadIn: "l", exampleSentence: "Because the river flooded the lower trail, hikers could see why the ranger closed that loop for the season.", exampleProtected: false } },
      ],
    };
    const finalized = finalizePauGradeSnapshot({
      snapshot: stale,
      sectionMeta: [
        { key: "body1", kind: "body" },
        { key: "intro", kind: "intro" },
      ],
      drafts: { body1: "Some text here.", intro: "" },
      thesis: "T",
      sentences: [],
    });
    expect(finalized.graderVersion).toBe(PAU_GRADER_VERSION);
    expect(finalized.sections[0]?.improvementHint?.exampleSentence).not.toBe(
      finalized.sections[1]?.improvementHint?.exampleSentence,
    );
    expect(finalized.reasoning).toMatch(/empty \(0%\)/i);
    expect(readFileSync("app/api/papers/[paperId]/pau-grade/route.ts", "utf8")).toContain("snapshotNeedsFullRegrade");
  });

  it("#261 first flow open reuses stored analysis when hashes match", () => {
    const plan = planFlowChecksOpen({
      analysis: { v: 1, at: 1, flags: [{ id: "f", type: "transition", sectionKey: "b", sentenceIndex: 0, reason: "r" }], sectionHashes: { b: "hash" } },
      currentHashes: { b: "hash" },
    });
    expect(plan.kind).toBe("reuse_cached");
    const incremental = planFlowChecksOpen({
      analysis: { v: 1, at: 1, flags: [], sectionHashes: { b: "old" } },
      currentHashes: { b: "new" },
    });
    expect(incremental.kind).toBe("incremental");
    expect(readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8")).toContain("planFlowChecksOpen");
    expect(readFileSync("app/api/papers/[paperId]/flow-checks/open/route.ts", "utf8")).not.toMatch(/if \(!analysis\)[\s\S]*runFlowAnalysisForSections/);
  });
});