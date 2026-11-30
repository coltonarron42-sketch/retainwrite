import { describe, expect, it } from "vitest";
import { LESSON_PROBE_OPENER } from "@/lib/coaching/memoryPath";
import { sectionStepLabel, sectionTeachLine } from "@/lib/coaching/researchCopy";
import { sectionJob } from "@/lib/stage1/assignment-sections";
import { stanceTurnParas } from "@/components/stages/loop/stance-chat";

const TITLE = "Relief and the WPA";
const THESIS = "Overall the New Deal reshaped what Americans expect from government.";

describe("student-named section job", () => {
  it("gives a real job from the title, and uses the assignment only when it already names those words", () => {
    const job = sectionJob({ title: TITLE });
    expect(job).toContain(TITLE);
    expect(job).not.toBe(TITLE);
    expect(job).not.toMatch(/Close the paper|Introduce the work/);
    expect(sectionJob({ title: TITLE, assignmentText: "Write about the New Deal." })).toBe(job);
    expect(sectionJob({ title: TITLE, assignmentText: "Discuss relief and the WPA." })).toMatch(/assignment brings it up/);
  });

  it("uses a thesis or plan without copying the student's sentence", () => {
    const job = sectionJob({ title: TITLE, thesis: THESIS });
    expect(job).toContain(TITLE);
    expect(job).not.toContain("reshaped");
    expect(job).not.toContain(THESIS);
    expect(sectionJob({ title: TITLE, plan: "three programs, then what they changed" })).toBe(job);
  });

  it("keeps a default job when a rename does not change the meaning, and regenerates when it does", () => {
    expect(
      sectionJob({
        title: "introduction",
        previousTitle: "Introduction",
        previousJob: "Introduce the work",
      }),
    ).toBe("Introduce the work");
    const next = sectionJob({
      title: "Relief Programs and Recovery",
      previousTitle: TITLE,
      previousJob: sectionJob({ title: TITLE }),
    });
    expect(next).toContain("Relief Programs and Recovery");
    expect(next).not.toContain(TITLE);
  });

  it("drops the colon until a job exists, and the teach still names the section before the ask", () => {
    expect(sectionStepLabel(1, 3, TITLE, "")).toBe(`Section 2 of 3 · ${TITLE}`);
    expect(sectionStepLabel(1, 3, TITLE, "")).not.toContain(":");
    const job = sectionJob({ title: TITLE });
    expect(sectionStepLabel(1, 3, TITLE, job)).toBe(`Section 2 of 3 · ${TITLE}: ${job}`);
    const teach = sectionTeachLine(TITLE);
    expect(teach).toContain(TITLE);
    expect(teach).not.toBe("Each section has one job in your paper; this is where you work out yours.");
    const paras = stanceTurnParas("probe", {
      section: { key: "relief", title: TITLE, needs: "", mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
    });
    expect(paras[0]).toBe(teach);
    expect(paras[1]).toBe(LESSON_PROBE_OPENER);
  });
});
