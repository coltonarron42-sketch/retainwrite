import { grokChatJson, MODEL_FAST } from "@/lib/ai/grok";
import {
  acceptModelJob,
  capitalizeJobLead,
  finishJobSentence,
  fullCoachingSentence,
  jobFitsPlace,
  reusedSectionJob,
  sectionJob,
  type SectionPlace,
} from "@/lib/stage1/assignment-sections";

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

type SectionJobInput = {
  title: string;
  assignmentText?: string | null;
  thesis?: string | null;
  plan?: string | null;
  previousTitle?: string | null;
  previousJob?: string | null;
  place?: SectionPlace | null;
};

function acceptedModelLine(job: string | null | undefined, title: string, place?: SectionPlace | null): string | null {
  const line = acceptModelJob(job, title);
  if (!line) return null;
  if (place && !jobFitsPlace(line, place)) return null;
  if (place === "first" && !fullCoachingSentence(line)) return null;
  return finishJobSentence(capitalizeJobLead(line));
}

/**
 * A rename asks for a new line. If the model times out or the line is rejected,
 * the previous model line stays. The generic part fallback is only for a section
 * that never had a model line. Two custom titles are not the same role, so
 * sectionJob would otherwise drop the old line.
 */
export function jobAfterMissedModel(input: SectionJobInput): string {
  const fallback = sectionJob({ title: input.title, place: input.place });
  const kept = acceptedModelLine(input.previousJob, input.title, input.place);
  if (!kept || kept === fallback) return sectionJob({ ...input, modelJob: null });
  return kept;
}

async function askModel(input: SectionJobInput): Promise<string | null> {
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
  if (!res.ok) return null;
  try {
    const parsed = JSON.parse(res.text) as { job?: string };
    return acceptedModelLine(parsed.job, input.title, input.place);
  } catch {
    return null;
  }
}

/** Model job when one comes back clean. One retry, then the previous model line. */
export async function generateSectionJob(
  input: SectionJobInput,
  ask: (input: SectionJobInput) => Promise<string | null> = askModel,
): Promise<string> {
  const reused = reusedSectionJob(input.previousJob, input.title, input.place, input.previousTitle);
  if (reused) return reused;
  const first = await ask(input);
  if (first) return first;
  const second = await ask(input);
  if (second) return second;
  return jobAfterMissedModel(input);
}
