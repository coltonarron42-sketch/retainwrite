import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sessionForNamedTitles } from "@/lib/coaching/named-session";
import { plansFromStudentSections } from "@/lib/coaching/namedSections";
import { autosaveDraftRows } from "@/lib/papers/autosave-rows";
import { portalSections } from "@/lib/papers/load";
import { paperSectionsFromLoop } from "@/lib/skeleton/sections";
import { assignmentSections } from "@/lib/stage1/assignment-sections";
import { buildStage2Roadmap } from "@/lib/stages/stage2-roadmap";

const read = (path: string) => readFileSync(path, "utf8");
const HISTORY = "History 201. Write a 2-page response paper in APA. Due December 8.";
const SAID = "Introduction, and a response to the chapter's main argument.";

describe("QA #110: named sections survive the save", () => {
  it("a named-section or roadmap save cannot leave loop_session as anything but the session JSON", () => {
    const plans = plansFromStudentSections(SAID);
    const session = sessionForNamedTitles({
      assignmentText: HISTORY,
      titles: plans.map((plan) => plan.title),
      utterance: SAID,
    });
    const named = autosaveDraftRows({ fieldKey: "loop_session", text: SAID, session });
    const roadmap = autosaveDraftRows({ fieldKey: "loop_session", text: "roadmap", session });
    for (const rows of [named, roadmap]) {
      const loopRows = rows.filter((row) => row.fieldKey === "loop_session");
      expect(loopRows).toHaveLength(1);
      expect(loopRows[0]!.draftText).not.toBe(SAID);
      expect(loopRows[0]!.draftText).not.toBe("roadmap");
      const parsed = portalSections(JSON.parse(loopRows[0]!.draftText));
      expect(parsed.sections.map((section) => section.title)).toEqual([
        "Introduction",
        "a response to the chapter's main argument",
      ]);
    }
    const stance = autosaveDraftRows({ fieldKey: "stance:intro", text: SAID, submitted: true, session });
    expect(stance.find((row) => row.fieldKey === "stance:intro")?.draftText).toBe(SAID);
    expect(JSON.parse(stance.find((row) => row.fieldKey === "loop_session")!.draftText).sections).toHaveLength(2);
  });

  it("the History sentence is two exact titles, and a reload shows them as unfinished", () => {
    expect(assignmentSections({ sheetText: HISTORY })).toEqual([]);
    const plans = plansFromStudentSections(SAID);
    expect(plans.map((plan) => plan.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
    const session = sessionForNamedTitles({
      assignmentText: HISTORY,
      titles: plans.map((plan) => plan.title),
      utterance: SAID,
    });
    const loaded = portalSections(JSON.parse(JSON.stringify(session)));
    expect(loaded.sections.map((section) => section.title)).toEqual(plans.map((plan) => plan.title));
    const rows = paperSectionsFromLoop(
      loaded.sections.map((section) => ({
        key: section.key,
        kind: section.kind,
        status: section.status,
        ideas: section.ideas,
        title: section.title,
      })),
    );
    expect(rows.map((row) => row.title)).toEqual(["Introduction", "a response to the chapter's main argument"]);
    expect(rows.every((row) => row.needsAttention && !row.completed)).toBe(true);
    expect(JSON.stringify(session)).not.toContain("structuralRequirements");
  });

  it("an empty roadmap does not move on, and a typed list is always saved", () => {
    const open = buildStage2Roadmap({ assignmentText: HISTORY });
    expect(open.rows).toEqual([]);
    expect(open.lines.join(" ")).not.toMatch(/Introduction|Body 1|Conclusion/);
    const loop = read("components/stages/loop/coaching-loop.tsx");
    const confirm = loop.slice(loop.indexOf("onConfirm={async"), loop.indexOf("onConfirm={async") + 400);
    expect(confirm).toContain("if (!rows.length) return");
    expect(confirm).toContain("await onRoadmapConfirm(rows)");
    expect(confirm).not.toContain("roadmapIsOpen(session)");
    expect(read("components/stages/loop/stage2-roadmap.tsx")).toContain("list.length ?");
    const chat = read("components/stages/stage1/pau-pau-confirm.tsx");
    const block = chat.slice(chat.indexOf("A list they type"), chat.indexOf("setReplying(true)"));
    expect(block).toContain("namedSectionsAck");
    expect(block).toContain("persistField");
    expect(block).toContain("structuralRequirements");
  });
});
