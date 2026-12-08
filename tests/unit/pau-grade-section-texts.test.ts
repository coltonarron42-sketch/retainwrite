import { describe, expect, it } from "vitest";
import { clientPauGradeView, clientSafePauGradePayload } from "@/lib/pau-grade/client-view";
import { mergeIncrementalPauGrade } from "@/lib/pau-grade/incremental-grade";
import {
  buildPauGradeModelUserPrompt,
  PAU_GRADE_PREVIOUS_TEXT_UNAVAILABLE,
} from "@/lib/pau-grade/model-grade-prompt";
import {
  backfillSnapshotSectionTexts,
  clientSafePauGradeSnapshot,
  snapshotWithSectionFingerprints,
} from "@/lib/pau-grade/section-texts";
import type { PauGradeHistory, PauGradeSnapshot } from "@/lib/pau-grade/types";
import { sectionTextHashes } from "@/lib/papers/section-text-hash";

const sections = [
  { key: "servant-leadership", title: "Servant Leadership", kind: "body", status: "confirmed" as const },
  { key: "intro", title: "Introduction", kind: "intro", status: "confirmed" as const },
];

const drafts = {
  "servant-leadership":
    "Our club leader asked each member what help they needed. Members stayed longer once the leader shared credit.",
  intro: "Intro paragraph.",
};

describe("pau grade sectionTexts on snapshots", () => {
  it("(a) new snapshots store sectionTexts and client view strips them", () => {
    const base: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 50,
      reasoning: "Grade.",
      basis: "student_goals",
      sections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 25,
          note: "Note.",
          meetsBar: false,
        },
      ],
    };
    const stored = snapshotWithSectionFingerprints(base, sections, drafts);
    expect(stored.sectionTexts?.["servant-leadership"]).toBe(drafts["servant-leadership"]);
    expect(stored.sectionHashes).toEqual(sectionTextHashes(sections, drafts));

    const merged = mergeIncrementalPauGrade({
      prior: stored,
      scoredSections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 30,
          note: "Slightly better.",
          meetsBar: false,
        },
      ],
      changedSectionKeys: ["servant-leadership"],
      currentHashes: sectionTextHashes(sections, {
        ...drafts,
        "servant-leadership": `${drafts["servant-leadership"]} Extra sentence.`,
      }),
      sectionMeta: sections,
      drafts: {
        ...drafts,
        "servant-leadership": `${drafts["servant-leadership"]} Extra sentence.`,
      },
      modelReasoning: "Updated.",
    });
    expect(merged.sectionTexts?.["servant-leadership"]).toContain("Extra sentence.");

    const safe = clientSafePauGradeSnapshot(merged);
    expect("sectionTexts" in safe).toBe(false);

    const history: PauGradeHistory = { v: 1, snapshots: [merged] };
    const view = clientPauGradeView(history);
    expect(view.ok && view.snapshot).toBeTruthy();
    if (view.ok) {
      expect("sectionTexts" in view.snapshot).toBe(false);
    }
    const payload = clientSafePauGradePayload({ ok: true, snapshot: merged, historyCount: 1 });
    const snap = payload.snapshot as PauGradeSnapshot;
    expect(snap.sectionTexts).toBeUndefined();
  });

  it("(b) incremental prompt includes previous text when stored on prior snapshot", () => {
    const priorText = "Old leader asked for help only.";
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 29,
      reasoning: "Prior.",
      basis: "student_goals",
      sectionHashes: { "servant-leadership": "old" },
      sectionTexts: { "servant-leadership": priorText },
      sections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 25,
          note: "Prior note.",
          meetsBar: false,
        },
      ],
    };
    const prompt = buildPauGradeModelUserPrompt({
      sections: [sections[0]!],
      drafts: { "servant-leadership": drafts["servant-leadership"] },
      thesis: "Leadership.",
      storyAngle: "Club",
      basisText: "Goals.",
      sectionKeysToScore: ["servant-leadership"],
      priorSnapshot: prior,
    });
    expect(prompt).toContain("Previous text:");
    expect(prompt).toContain(priorText);
    expect(prompt).toContain("Current text:");
    expect(prompt).toContain("club leader asked");
    expect(prompt).not.toContain(PAU_GRADE_PREVIOUS_TEXT_UNAVAILABLE);
  });

  it("(c) without stored previous text, prompt marks unavailable and forbids add/remove claims", () => {
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 1,
      totalPercent: 29,
      reasoning: "Prior.",
      basis: "student_goals",
      sectionHashes: { "servant-leadership": "old" },
      sections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 25,
          note: "Prior note.",
          meetsBar: false,
        },
      ],
    };
    const prompt = buildPauGradeModelUserPrompt({
      sections: [sections[0]!],
      drafts: { "servant-leadership": drafts["servant-leadership"] },
      thesis: "Leadership.",
      storyAngle: "Club",
      basisText: "Goals.",
      sectionKeysToScore: ["servant-leadership"],
      priorSnapshot: prior,
    });
    expect(prompt).toContain(PAU_GRADE_PREVIOUS_TEXT_UNAVAILABLE);
    expect(prompt).not.toMatch(/Previous text: Our club leader/);
  });

  it("(d) no-edit backfill adds sectionTexts without changing scores or notes", () => {
    const prior: PauGradeSnapshot = {
      v: 1,
      at: 100,
      totalPercent: 42,
      reasoning: "Keep this reasoning.",
      basis: "student_goals",
      sectionHashes: sectionTextHashes(sections, drafts),
      sections: [
        {
          sectionKey: "servant-leadership",
          title: "Servant Leadership",
          scorePercent: 65,
          note: "Fresh note after edit.",
          meetsBar: false,
        },
        {
          sectionKey: "intro",
          title: "Introduction",
          scorePercent: 40,
          note: "Intro stable.",
          meetsBar: false,
        },
      ],
    };
    const refreshed = backfillSnapshotSectionTexts({ ...prior, at: Date.now() }, sections, drafts);
    expect(refreshed.totalPercent).toBe(42);
    expect(refreshed.reasoning).toBe("Keep this reasoning.");
    expect(refreshed.sections).toEqual(prior.sections);
    expect(refreshed.sectionTexts?.["servant-leadership"]).toBe(drafts["servant-leadership"]);
    expect(refreshed.sectionTexts?.intro).toBe(drafts.intro);

    const withTexts: PauGradeSnapshot = {
      ...prior,
      sectionTexts: { intro: "already" },
    };
    expect(backfillSnapshotSectionTexts(withTexts, sections, drafts)).toBe(withTexts);
  });
});