import { grokChatJson, MODEL_FAST } from "@/lib/ai/grok";
import { acceptModelJob, sectionJob } from "@/lib/stage1/assignment-sections";

export const SECTION_JOB_SYSTEM = [
  "You write one coaching job line for a paper section.",
  "One short sentence, under 18 words. Name the section's role in this paper.",
  "Ground it in the title plus the thesis or plan when those are given. Do not invent assignment requirements.",
  "Do not repeat the section title. Do not write a sentence the student could paste into the paper.",
  "If the section is an opening or a closing, say that it opens or closes.",
  'Return JSON: {"job": string}',
].join(" ");

export function sectionJobUser(input: {
  title: string;
  assignmentText?: string | null;
  thesis?: string | null;
  plan?: string | null;
  role?: string | null;
}): string {
  return [
    `Section title (do not copy it): ${input.title}`,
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
}): Promise<string> {
  const res = await grokChatJson({
    model: MODEL_FAST,
    system: SECTION_JOB_SYSTEM,
    user: sectionJobUser(input),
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
