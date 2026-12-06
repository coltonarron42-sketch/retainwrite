import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { startRoadmapRevise } from "@/lib/stages/roadmap-revise";

type Section = { key: string; title: string; needs: string };
type Paper = { sections: Section[] };

describe("roadmap revise commits before section-job (#239)", () => {
  it("commits the optimistic list before jobsFromModel resolves", async () => {
    const built: Section[] = [
      { key: "intro", title: "Introduction", needs: "Open the paper." },
      { key: "body", title: "Servant Leadership", needs: "Develop the argument." },
    ];
    const optimistic: Paper = { sections: built };
    const hydrated: Section[] = built.map((row) => ({ ...row, needs: "Model-filled job line." }));
    let resolveJobs!: (value: Section[]) => void;
    const jobs = new Promise<Section[]>((resolve) => {
      resolveJobs = resolve;
    });
    const commits: Paper[] = [];
    let pending = false;
    startRoadmapRevise(optimistic, built, [], {
      persist: false,
      jobsFromModel: () => jobs,
      commit: (session) => commits.push(session),
      save: async () => true,
      onPending: (value) => {
        pending = value;
      },
    });
    expect(commits).toHaveLength(1);
    expect(commits[0]?.sections.map((row) => row.title)).toEqual(["Introduction", "Servant Leadership"]);
    expect(pending).toBe(true);
    await Promise.resolve();
    expect(commits).toHaveLength(1);
    resolveJobs(hydrated);
    await jobs;
    await Promise.resolve();
    await Promise.resolve();
    expect(commits).toHaveLength(2);
    expect(commits[1]?.sections[0]?.needs).toBe("Model-filled job line.");
    expect(pending).toBe(false);
  });

  it("wires coaching-loop so commit is not blocked on await jobsFromModel", () => {
    const loop = readFileSync("components/stages/loop/coaching-loop.tsx", "utf8");
    const revise = loop.slice(loop.indexOf("function onRoadmapRevise"), loop.indexOf("async function onRoadmapConfirm"));
    expect(revise).toContain("startRoadmapRevise");
    expect(revise).not.toMatch(/await jobsFromModel/);
    expect(revise).not.toMatch(/await saveLoop/);
  });
});