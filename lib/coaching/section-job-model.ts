import { grokChatJson, MODEL_FAST } from "@/lib/ai/grok";
import { acceptModelJob, reusedSectionJob, sectionJob, type SectionPlace } from "@/lib/stage1/assignment-sections";

export const SECTION_JOB_SYSTEM = [
  "You write one coaching job line for a paper section.",
  "Write one complete sentence with a subject, under 18 words, such as a line that starts with This section or This part.",
  "Never start with an imperative fragment.",
  "Ground it in the title plus the thesis or plan when those are given. Do not invent assignment requirements.",
  "Do not repeat the section title. Do not write a sentence the student could paste into the paper.",
  "Only the first section opens the paper. Only the last section closes it. A middle section develops or supports the argument.",
  'Return JSON: {"job": string}',
].join(" ");

export function sectionJobUser(input: {
  title: string;
  assignmentText?: string | null;
  thesis?: string | null;
  plan?: string | null;
  role?: string | null;
  place?: SectionPlace | null;
}): string {
  const position =
    input.place === "first"
      ? "Position: first section. The job opens the paper. Do not say it closes the paper."
      : input.place === "last"
        ? "Position: last section. The job closes the paper. Do not say it opens the paper."
        : input.place === "middle"
          ? "Position: middle section. The job develops or supports the argument. Do not say it opens or closes the paper."
          : "";
  return [
    `Section title (do not copy it): ${input.title}`,
    position,
    input.role ? `Role to keep: ${input.role}` : "",
    input.assignmentText ? `Assignment: ${input.assignmentText.slice(0, 800)}` : "",
    input.thesis ? `Thesis or decision, already theirs: ${input.thesis.slice(0, 400)}` : "",
    input.plan ? `Plan, already theirs: ${input.plan.slice(0, 400)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Model job when one comes back clean. Otherwise the role line, which does not repeat the title. */
export async function generateSectionJob(input: {
  title: string;
  assignmentText?: string | null;
  thesis?: string | null;
  plan?: string | null;
  previousTitle?: string | null;
  previousJob?: string | null;
  place?: SectionPlace | null;
}): Promise<string> {
  const reused = reusedSectionJob(input.previousJob, input.title, input.place, input.previousTitle);
  if (reused) return reused;
  const res = await grokChatJson({
    model: MODEL_FAST,
    system: SECTION_JOB_SYSTEM,
    user: sectionJobUser({ ...input, place: input.place }),
    reasoningEffort: "none",
    timeoutMs: 8_000,
    jsonSchema: {
      name: "section_job",
      schema: { type: "object", additionalProperties: false, required: ["job"], properties: { job: { type: "string" } } },
    },
  });
  let modelJob: string | null = null;
  if (res.ok) {
    try {
      const parsed = JSON.parse(res.text) as { job?: string };
      modelJob = acceptModelJob(parsed.job, input.title);
    } catch {
      modelJob = null;
    }
  }
  return sectionJob({ ...input, modelJob });
}
