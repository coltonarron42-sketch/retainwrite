import { assignmentRequirementsSchema, type AssignmentRequirements } from "@/lib/assignment/schema";
import type { ResumePointer } from "@/lib/papers/resume";
import type { DemoPaper } from "@/lib/demo/store";
import { initialStageProgress } from "@/lib/stages/assert";
import { createClient } from "@/lib/supabase/server";

export type ListedPaper = DemoPaper & { has_draft: boolean };

export async function listAccountPapers(userId: string): Promise<ListedPaper[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("papers")
    .select(
      "id, title, course, due_date, assignment_prompt, required_length, citation_style, is_free_paper, funded_by, audio_unlocked, current_stage, resume",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  const ids = (data ?? []).map((row) => row.id as string);
  const drafted = new Set<string>();
  if (ids.length) {
    const { data: saves } = await supabase
      .from("paper_autosaves")
      .select("paper_id, field_key")
      .eq("user_id", userId)
      .in("paper_id", ids)
      .like("field_key", "draft:%");
    for (const row of saves ?? []) {
      const key = String(row.field_key ?? "");
      if (key.startsWith("draft:") && !key.endsWith(":wip")) drafted.add(String(row.paper_id));
    }
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    course: row.course,
    due_date: row.due_date,
    assignment_prompt: row.assignment_prompt,
    required_length: row.required_length,
    citation_style: row.citation_style,
    is_free_paper: row.is_free_paper,
    funded_by: row.funded_by,
    audio_unlocked: row.audio_unlocked,
    current_stage: row.current_stage,
    resume: (row.resume as ResumePointer | null) ?? null,
    stage_progress: initialStageProgress().map((stage) => ({
      ...stage,
      status:
        stage.stage < row.current_stage
          ? ("complete" as const)
          : stage.stage === row.current_stage
            ? ("in_progress" as const)
            : ("locked" as const),
      data: {},
    })),
    has_draft: drafted.has(row.id),
  }));
}

export async function loadAccountPaper(userId: string, paperId: string): Promise<{
  paper: DemoPaper;
  requirements: AssignmentRequirements | null;
  rawText: string;
  storyAnswer: string | null;
} | null> {
  const supabase = await createClient();
  const { data: paper } = await supabase
    .from("papers")
    .select(
      "id, title, course, due_date, assignment_prompt, required_length, citation_style, is_free_paper, funded_by, audio_unlocked, current_stage",
    )
    .eq("id", paperId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!paper) return null;

  const { data: stages } = await supabase
    .from("stage_progress")
    .select("stage, status, data")
    .eq("paper_id", paperId)
    .eq("user_id", userId);

  const { data: assignment } = await supabase
    .from("assignments")
    .select("requirements, raw_text, confirmed_at, story_angle")
    .eq("paper_id", paperId)
    .eq("user_id", userId)
    .maybeSingle();

  const parsed = assignment
    ? assignmentRequirementsSchema.safeParse(assignment.requirements)
    : null;

  const progress = initialStageProgress().map((stage) => {
    const saved = stages?.find((row) => row.stage === stage.stage);
    return {
      stage: stage.stage,
      status: saved?.status ?? stage.status,
      data: (saved?.data as Record<string, unknown>) ?? {},
    };
  });

  return {
    paper: {
      id: paper.id,
      title: paper.title,
      course: paper.course,
      due_date: paper.due_date,
      assignment_prompt:
        paper.assignment_prompt?.trim() ||
        assignment?.raw_text?.trim() ||
        (parsed?.success ? parsed.data.topic.value || parsed.data.promptQuestion.value : null) ||
        null,
      required_length: paper.required_length,
      citation_style: paper.citation_style,
      is_free_paper: paper.is_free_paper,
      funded_by: paper.funded_by,
      audio_unlocked: paper.audio_unlocked,
      current_stage: paper.current_stage,
      stage_progress: progress,
    },
    requirements: parsed?.success ? parsed.data : null,
    rawText: assignment?.raw_text ?? "",
    storyAnswer:
      assignment &&
      typeof (assignment.story_angle as { text?: string } | null)?.text === "string"
        ? (assignment.story_angle as { text: string }).text
        : null,
  };
}

export type PortalSection = {
  key: string;
  title: string;
  kind: string;
  status: string;
  ideas: string[];
  skeletonTitle?: string;
  skeletonSummary?: string;
  mode: "lesson" | "memory";
  chosenLead: string | null;
  teachAspect: string | null;
};

export type PaperPortal = {
  paper: DemoPaper;
  requirements: AssignmentRequirements | null;
  rawText: string;
  sections: PortalSection[];
  drafts: Record<string, string>;
  promptType: "lesson" | "personal_experience" | "mixed";
  storyAngle: string;
  thesis: string;
};

const PROMPT_TYPES = new Set(["lesson", "personal_experience", "mixed"]);

export function portalSections(value: unknown): { sections: PortalSection[]; promptType: PaperPortal["promptType"] } {
  const empty = { sections: [] as PortalSection[], promptType: "mixed" as const };
  if (!value || typeof value !== "object") return empty;
  const record = value as { sections?: unknown; extraction?: { promptType?: unknown } };
  const promptRaw = record.extraction?.promptType;
  const promptType = typeof promptRaw === "string" && PROMPT_TYPES.has(promptRaw) ? (promptRaw as PaperPortal["promptType"]) : "mixed";
  if (!Array.isArray(record.sections)) return { sections: [], promptType };
  const sections: PortalSection[] = [];
  for (const item of record.sections) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const key = typeof row.key === "string" ? row.key.trim() : "";
    if (!key) continue;
    const title = typeof row.title === "string" && row.title.trim() ? row.title : key;
    sections.push({
      key,
      title,
      kind: typeof row.kind === "string" ? row.kind : "body",
      status: typeof row.status === "string" ? row.status : "open",
      ideas: Array.isArray(row.ideas) ? row.ideas.filter((idea): idea is string => typeof idea === "string") : [],
      skeletonTitle: typeof row.skeletonTitle === "string" ? row.skeletonTitle : undefined,
      skeletonSummary: typeof row.skeletonSummary === "string" ? row.skeletonSummary : undefined,
      mode: row.mode === "memory" ? "memory" : "lesson",
      chosenLead: typeof row.chosenLead === "string" ? row.chosenLead : null,
      teachAspect: typeof row.teachAspect === "string" ? row.teachAspect : null,
    });
  }
  return { sections, promptType };
}

/** The paper, its locked sections, and the sentences the student saved. No model text. */
export async function loadPaperPortal(userId: string, paperId: string): Promise<PaperPortal | null> {
  const loaded = await loadAccountPaper(userId, paperId);
  if (!loaded) return null;
  const supabase = await createClient();
  const [{ data: paperRow }, { data: saves }] = await Promise.all([
    supabase.from("papers").select("resume").eq("id", paperId).eq("user_id", userId).maybeSingle(),
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", userId),
  ]);
  let session: unknown = null;
  const drafts: Record<string, string> = {};
  for (const row of saves ?? []) {
    const key = String(row.field_key ?? "");
    if (key === "loop_session") {
      try {
        session = row.draft_text ? JSON.parse(row.draft_text) : null;
      } catch {
        session = null;
      }
      continue;
    }
    if (key.startsWith("draft:") && !key.endsWith(":wip")) {
      const sectionKey = key.slice("draft:".length);
      if (sectionKey && String(row.draft_text ?? "").trim()) drafts[sectionKey] = String(row.draft_text);
    }
  }
  const parsed = portalSections(session);
  const intro = parsed.sections.find((section) => section.kind === "intro");
  const thesis = (intro?.ideas ?? []).map((idea) => idea.trim()).find(Boolean) ?? "";
  return {
    paper: {
      ...loaded.paper,
      resume: (paperRow?.resume as DemoPaper["resume"]) ?? null,
    },
    requirements: loaded.requirements,
    rawText: loaded.rawText,
    sections: parsed.sections,
    drafts,
    promptType: parsed.promptType,
    storyAngle: loaded.storyAnswer ?? "",
    thesis,
  };
}
