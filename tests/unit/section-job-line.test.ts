import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sectionLabel } from "@/lib/coach/welcome-back";
import { LESSON_PROBE_OPENER } from "@/lib/coaching/memoryPath";
import { FIRST_SECTION_TEACH, LAST_SECTION_TEACH, MIDDLE_SECTION_TEACH, sectionStepLabel, sectionTeachLine } from "@/lib/coaching/researchCopy";
import { acceptModelJob, capitalizeJobLead, finishJobSentence, reusedSectionJob, sectionJob, sectionPlace } from "@/lib/stage1/assignment-sections";
import { storedSectionJob } from "@/lib/stages/stage2-roadmap";
import { probeLead, stanceTurnParas } from "@/components/stages/loop/stance-chat";
import { probingQuestions } from "@/lib/stages/stance-intent";
import { derivedPaperTitle } from "@/lib/copy/topic-phrase";
import { resolveRoadmapEdit, type RoadmapRow } from "@/lib/stages/stage2-roadmap";

const TITLE = "Relief and the WPA";

describe("student-named section job", () => {
  it("uses a model job when it does not repeat the title, and a role line when the model is missing", () => {
    const grounded = "This part shows how relief programs like the WPA grew federal power";
    expect(acceptModelJob(grounded, TITLE)).toBe(grounded);
    expect(sectionJob({ title: TITLE, modelJob: grounded })).toBe(`${grounded}.`);
    expect(acceptModelJob("Show how relief programs like the WPA grew federal power", TITLE)).toBeNull();
    expect(acceptModelJob(`Work out the one job of ${TITLE} in this paper`, TITLE)).toBeNull();
    const fallback = sectionJob({ title: TITLE });
    expect(fallback.toLowerCase()).not.toContain("relief and the wpa");
    expect(fallback).toMatch(/piece of the argument|supports the point/);
  });

  it("keeps the closing or opening role when that section is renamed", () => {
    const current: RoadmapRow[] = [
      { key: "intro", title: "Introduction", job: "Introduce the work", estimate: null },
      { key: "end", title: "Conclusion", job: "Close the paper", estimate: null },
    ];
    const next = resolveRoadmapEdit(current, "Rename Conclusion to Lasting Legacy");
    expect(next?.[1]?.title).toBe("Lasting Legacy");
    expect(next?.[1]?.job.toLowerCase()).toMatch(/clos/);
    expect(next?.[1]?.job.toLowerCase()).not.toContain("lasting legacy");
    expect(resolveRoadmapEdit(current, "Rename Introduction to introduction")?.[0]?.job).toBe("Introduce the work.");
  });

  it("teaches the role, then asks, and does not lowercase a student title", () => {
    expect(sectionStepLabel(1, 3, TITLE, "")).toBe(`Section 2 of 3 · ${TITLE}`);
    const teach = sectionTeachLine(TITLE);
    expect(teach.toLowerCase()).not.toContain("relief and the wpa");
    expect(teach).not.toBe("Each section has one job in your paper; this is where you work out yours.");
    const paras = stanceTurnParas("probe", {
      section: { key: "relief", title: TITLE, needs: sectionJob({ title: TITLE }), mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 1,
    });
    expect(paras[0]).toBe(MIDDLE_SECTION_TEACH);
    expect(paras[0]).not.toContain("piece of the argument");
    expect(paras[1]).toBe(LESSON_PROBE_OPENER);
    const job = "This section examines WPA projects to show how the New Deal shifted relief from local to federal control.";
    const middle = stanceTurnParas("probe", {
      section: { key: "relief", title: TITLE, needs: job, mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 1,
      count: 3,
    });
    expect(middle[0]).toBe(MIDDLE_SECTION_TEACH);
    expect(middle[0]).not.toContain("examines WPA");
    expect(middle[1]).toBe(LESSON_PROBE_OPENER);
    const footer = sectionStepLabel(1, 3, TITLE, job);
    expect(footer).toContain(job);
    expect(footer).not.toContain(MIDDLE_SECTION_TEACH);
    expect(stanceTurnParas("probe", {
      section: { key: "intro", title: "Introduction", needs: job, mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 0,
      count: 3,
    })[0]).toBe(FIRST_SECTION_TEACH);
    expect(stanceTurnParas("probe", {
      section: { key: "end", title: "Conclusion", needs: job, mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 2,
      count: 3,
    })[0]).toBe(LAST_SECTION_TEACH);
    expect(sectionTeachLine("The Hook", "first")).toBe(FIRST_SECTION_TEACH);
    expect(sectionTeachLine("The Hook", "first")).not.toBe(MIDDLE_SECTION_TEACH);
    const renamedFirst = stanceTurnParas("probe", {
      section: { key: "intro", title: "The Hook", needs: "This section opens the paper by introducing the argument.", mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 0,
      count: 3,
    });
    expect(renamedFirst[0]).toBe(FIRST_SECTION_TEACH);
    expect(renamedFirst[1]).toBe(LESSON_PROBE_OPENER);
    expect(sectionTeachLine("Lasting Legacy", "last")).toBe(LAST_SECTION_TEACH);
    expect(sectionTeachLine("Lasting Legacy", "last")).not.toBe(MIDDLE_SECTION_TEACH);
    const closingJob = "This section closes the paper by underscoring how the New Deal permanently expanded federal power.";
    const renamedLast = stanceTurnParas("probe", {
      section: { key: "end", title: "Lasting Legacy", needs: closingJob, mode: "lesson", ideas: [], concept: null } as never,
      card: null,
      mirrorAsk: "",
      activeTrigger: null,
      index: 2,
      count: 3,
    });
    expect(renamedLast[0]).toBe(LAST_SECTION_TEACH);
    expect(renamedLast[0]).not.toContain("Lasting Legacy");
    expect(renamedLast[1]).toBe(LESSON_PROBE_OPENER);
    expect(sectionStepLabel(2, 3, "Lasting Legacy", closingJob)).toContain("closes the paper");
    expect(renamedLast[0]).not.toContain("closes the paper");
    expect(readFileSync("components/stages/loop/stance-chat.tsx", "utf8")).toContain("sectionPlace(active, sections.length)");
    expect(probeLead(1, TITLE)).toBe(`On to ${TITLE}.`);
    expect(probingQuestions({ title: TITLE }).join(" ")).toContain(TITLE);
    expect(probingQuestions({ title: TITLE }).join(" ")).not.toMatch(/your relief/i);
  });

  it("does not add an article before a student title, and title-cases a derived paper title", () => {
    expect(sectionLabel(TITLE)).toBe(TITLE);
    expect(sectionLabel("Introduction")).toBe("the Introduction");
    expect(derivedPaperTitle("arguing how the New Deal expanded federal power")).toBe(
      "How the New Deal Expanded Federal Power",
    );
    expect(readFileSync("app/api/papers/[paperId]/section-job/route.ts", "utf8")).toContain("generateSectionJob");
    expect(readFileSync("lib/coaching/section-job-model.ts", "utf8")).toContain("grokChatJson");
  });

  it("capitalizes a stored job line and leaves the student title alone", () => {
    const raw = "closes by summarizing why the programs lasted";
    expect(capitalizeJobLead(raw)).toBe("Closes by summarizing why the programs lasted");
    expect(capitalizeJobLead("Introduce the work")).toBe("Introduce the work");
    const stored = sectionJob({
      title: "Lasting Legacy",
      previousTitle: "Conclusion",
      previousJob: "Close the paper",
      modelJob: raw,
    });
    expect(stored.charAt(0)).toBe("C");
    expect(stored.toLowerCase()).not.toContain("lasting legacy");
    expect(storedSectionJob({ needs: raw })).toBe("Closes by summarizing why the programs lasted.");
    const footer = sectionStepLabel(2, 3, "Lasting Legacy", raw);
    expect(footer).toContain("Lasting Legacy");
    expect(footer).toContain("Closes by summarizing why the programs lasted");
    expect(footer).not.toContain("closes by");
  });

  it("keeps a closer that names Conclusion, and does not fall back to a bare imperative", () => {
    const closer = "The conclusion ties the New Deal's expansion of federal power to its lasting impact";
    expect(acceptModelJob(closer, "Conclusion")).toBe(closer);
    expect(acceptModelJob(`Work out the one job of ${TITLE} in this paper`, TITLE)).toBeNull();
    const fallback = sectionJob({ title: "Conclusion", place: "last" });
    expect(fallback).toBe("This section closes the paper by pulling the argument together and saying why it matters.");
    expect(fallback).not.toBe("Close the paper");
    expect(fallback.endsWith(".")).toBe(true);
    const renamed = sectionJob({
      title: "Lasting Legacy",
      previousTitle: "Conclusion",
      modelJob: closer,
      place: "last",
    });
    expect(renamed).toBe(`${closer}.`);
    expect(renamed).not.toContain("Lasting Legacy");
    expect(sectionJob({ title: "Introduction", place: "first" })).toBe(
      "This section opens the paper and says what it will argue.",
    );
  });

  it("lets only the first section open and only the last section close", () => {
    const opener = "Opens the paper by showing how relief programs like the WPA demonstrated federal growth";
    const middle = sectionJob({ title: "Relief and the WPA", modelJob: opener, place: "middle" });
    expect(middle.charAt(0)).toBe(middle.charAt(0).toUpperCase());
    expect(middle.toLowerCase()).not.toMatch(/\bopens?\b/);
    expect(middle.toLowerCase()).toMatch(/develop|support/);
    expect(middle).not.toContain("Relief and the WPA");
    expect(sectionJob({ title: "Introduction", modelJob: opener, place: "first" })).toBe(
      "This section opens the paper and says what it will argue.",
    );
    const closing = sectionJob({
      title: "Lasting Legacy",
      previousTitle: "Conclusion",
      previousJob: "Close the paper",
      modelJob: "closes by summarizing why the programs lasted",
      place: "last",
    });
    expect(closing).toBe("Closes by summarizing why the programs lasted.");
    const fragment = "Introduce the thesis that the New Deal expanded federal power";
    expect(acceptModelJob(fragment, "Introduction")).toBeNull();
    expect(sectionJob({ title: "Introduction", modelJob: fragment, place: "first" })).toBe(
      "This section opens the paper and says what it will argue.",
    );
    const thesisIntro = "This section opens the paper by stating the thesis that federal power grew";
    expect(sectionJob({ title: "Introduction", modelJob: thesisIntro, place: "first" })).toBe(`${thesisIntro}.`);
    const middleLine = "Shows how WPA relief programs illustrate the New Deal's growth of federal power";
    expect(sectionJob({ title: "Relief and the WPA", modelJob: middleLine, place: "middle" })).toBe(`${middleLine}.`);
    const closerLine = "The conclusion ties the New Deal's expansion of federal power to its lasting constitutional impact";
    expect(sectionJob({ title: "Conclusion", modelJob: closerLine, place: "last" })).toBe(`${closerLine}.`);
    expect(finishJobSentence(`${thesisIntro}.`)).toBe(`${thesisIntro}.`);
    expect(finishJobSentence(`${thesisIntro}...`)).toBe(`${thesisIntro}.`);
    expect(sectionPlace(0, 3)).toBe("first");
    expect(sectionPlace(1, 3)).toBe("middle");
    expect(sectionPlace(2, 3)).toBe("last");

    const rows: RoadmapRow[] = [
      { key: "intro", title: "Introduction", job: "Introduce the work", estimate: null },
      { key: "relief", title: "Relief and the WPA", job: opener, estimate: null },
      { key: "end", title: "Conclusion", job: "Close the paper", estimate: null },
    ];
    const renamed = resolveRoadmapEdit(rows, "Rename Relief and the WPA to Relief Programs");
    expect(renamed?.[1]?.title).toBe("Relief Programs");
    expect(renamed?.[1]?.job.toLowerCase()).not.toMatch(/\bopens?\b/);
    expect(renamed?.[0]?.job).toBe("Introduce the work");
    expect(renamed?.[2]?.job.toLowerCase()).toMatch(/clos/);
    expect(readFileSync("app/api/papers/[paperId]/section-job/route.ts", "utf8")).toContain("sectionPlace(index, body.sections.length)");
  });

  it("keeps valid model lines when the same titles are submitted again, and replaces only a rejected line", () => {
    const intro = "This section opens the paper by introducing the argument that the New Deal expanded federal power";
    const middle = "This part shows how relief programs like the WPA grew federal power";
    const closer = "The conclusion ties the New Deal's expansion of federal power to its lasting impact";
    const current: RoadmapRow[] = [
      { key: "intro", title: "Introduction", job: intro, estimate: null },
      { key: "relief", title: "Relief and the WPA", job: middle, estimate: null },
      { key: "end", title: "Conclusion", job: closer, estimate: null },
    ];
    const kept = resolveRoadmapEdit(current, "Introduction, Relief and the WPA, Conclusion");
    expect(kept?.map((row) => row.job)).toEqual([`${intro}.`, `${middle}.`, `${closer}.`]);
    expect(reusedSectionJob(intro, "Introduction", "first", "Introduction")).toBe(`${intro}.`);
    const rejected: RoadmapRow[] = [
      { key: "intro", title: "Introduction", job: "Introduce the thesis that the New Deal expanded federal power", estimate: null },
      { key: "relief", title: "Relief and the WPA", job: middle, estimate: null },
      { key: "end", title: "Conclusion", job: "This section opens the paper by restating the argument", estimate: null },
    ];
    const next = resolveRoadmapEdit(rejected, "Introduction, Relief and the WPA, Conclusion");
    expect(next?.[0]?.job).toBe("This section opens the paper and says what it will argue.");
    expect(next?.[1]?.job).toBe(`${middle}.`);
    expect(next?.[2]?.job).toBe("This section closes the paper by pulling the argument together and saying why it matters.");
    expect(next?.[0]?.job.endsWith(".")).toBe(true);
    expect(next?.[2]?.job).not.toBe("Close the paper");
    const model = readFileSync("lib/coaching/section-job-model.ts", "utf8");
    expect(model.indexOf("reusedSectionJob")).toBeLessThan(model.indexOf("grokChatJson({"));
  });
});
