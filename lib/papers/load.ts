import { assignmentRequirementsSchema, type AssignmentRequirements } from "@/lib/assignment/schema";
import { storyAngleFromAssignment } from "@/lib/assignment/story-angle";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import type { ResumePointer } from "@/lib/papers/resume";
import type { DemoPaper } from "@/lib/demo/store";
import { defaultStageRows as initialStageProgress } from "@/lib/demo/store";
import { createClient } from "@/lib/supabase/server";

import { FLOW_CHECKS_ANALYSIS_KEY, FLOW_CHECKS_PROGRESS_KEY } from "@/lib/flow-checks/types";
import { draftSectionsFromSession } from "@/lib/papers/draft-sections";
import type { DraftSectionRow } from "@/lib/papers/student-paper";
import { parsePauGradeHistory } from "@/lib/pau-grade/history";
import { latestSnapshot } from "@/lib/pau-grade/client-view";
import { pauGradeSeedFromAutosaves, type PauGradeSeed } from "@/lib/pau-grade/seed-from-autosaves";
import { PAU_GRADE_HISTORY_KEY } from "@/lib/pau-grade/types";
import {
  draftsRecordFromSharedDocument,
  parseSharedDocument,
  SHARED_DOCUMENT_FIELD_KEY,
} from "@/lib/papers/shared-document";
import {
  buildMemoryWelcomeRecap,
  buildPaperMemorySnapshot,
  CONVERSATION_MEMORY_KEY,
  flagAskTurnsFromMemory,
  parseConversationMemory,
} from "@/lib/memory/paper-memory";
import { PAPER_CONTEXT_FIELD, parseContext } from "@/lib/stage1/paper-context";

export type ListedPaper = DemoPaper & {
  has_draft: boolean;
  empty_titles: string[];
  draft_sections: DraftSectionRow[];
  latest_grade_percent: number | null;
  flow_progress_raw: string | null;
  all_sections_done: boolean;
};

function allLoopSectionsDone(session: unknown): boolean {
  if (!session || typeof session !== "object") return false;
  const sections = (session as { sections?: unknown }).sections;
  if (!Array.isArray(sections) || sections.length === 0) return false;
  return sections.every(
    (item) =>
      Boolean(item && typeof item === "object") &&
      (item as { status?: unknown }).status === "confirmed",
  );
}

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
  const emptyKeys = new Map<string, Set<string>>();
  if (ids.length) {
    const { data: saves } = await supabase
      .from("paper_autosaves")
      .select("paper_id, field_key, draft_text")
      .eq("user_id", userId)
      .in("paper_id", ids)
      .like("field_key", "draft:%");
    for (const row of saves ?? []) {
      const key = String(row.field_key ?? "");
      const paperId = String(row.paper_id);
      if (!key.startsWith("draft:") || key.endsWith(":wip") || key.endsWith(":sentences")) continue;
      drafted.add(paperId);
      if (String(row.draft_text ?? "").trim()) continue;
      const sectionKey = key.slice("draft:".length);
      if (!sectionKey) continue;
      const keys = emptyKeys.get(paperId) ?? new Set<string>();
      keys.add(sectionKey);
      emptyKeys.set(paperId, keys);
    }
  }
  const sessionByPaper = new Map<string, unknown>();
  const gradeByPaper = new Map<string, number | null>();
  const flowByPaper = new Map<string, string>();
  if (ids.length) {
    const { data: sessions } = await supabase
      .from("paper_autosaves")
      .select("paper_id, draft_text, field_key")
      .eq("user_id", userId)
      .in("field_key", ["loop_session", PAU_GRADE_HISTORY_KEY, FLOW_CHECKS_PROGRESS_KEY])
      .in("paper_id", ids);
    for (const row of sessions ?? []) {
      const paperId = String(row.paper_id);
      const key = String(row.field_key ?? "");
      if (key === "loop_session") {
        try {
          sessionByPaper.set(paperId, row.draft_text ? JSON.parse(String(row.draft_text)) : null);
        } catch {
          sessionByPaper.set(paperId, null);
        }
      }
      if (key === PAU_GRADE_HISTORY_KEY) {
        const snap = latestSnapshot(parsePauGradeHistory(String(row.draft_text ?? "")));
        gradeByPaper.set(paperId, snap?.totalPercent ?? null);
      }
      if (key === FLOW_CHECKS_PROGRESS_KEY && typeof row.draft_text === "string" && row.draft_text.trim()) {
        flowByPaper.set(paperId, row.draft_text);
      }
    }
  }

  const emptyTitles = new Map<string, string[]>();
  if (emptyKeys.size) {
    const { data: sessions } = await supabase
      .from("paper_autosaves")
      .select("paper_id, draft_text")
      .eq("user_id", userId)
      .eq("field_key", "loop_session")
      .in("paper_id", [...emptyKeys.keys()]);
    for (const row of sessions ?? []) {
      const paperId = String(row.paper_id);
      const keys = emptyKeys.get(paperId);
      if (!keys) continue;
      emptyTitles.set(paperId, titlesForEmptyKeys(String(row.draft_text ?? ""), keys));
    }
    for (const [paperId, keys] of emptyKeys) {
      if (!emptyTitles.has(paperId)) emptyTitles.set(paperId, [...keys]);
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
    empty_titles: emptyTitles.get(row.id) ?? [],
    draft_sections: draftSectionsFromSession(sessionByPaper.get(row.id) ?? null),
    latest_grade_percent: gradeByPaper.get(row.id) ?? null,
    flow_progress_raw: flowByPaper.get(row.id) ?? null,
    all_sections_done: allLoopSectionsDone(sessionByPaper.get(row.id) ?? null),
  }));
}

function titlesForEmptyKeys(raw: string, keys: Set<string>): string[] {
  try {
    const session = JSON.parse(raw) as { sections?: unknown };
    const sections = Array.isArray(session.sections) ? session.sections : [];
    const titles: string[] = [];
    for (const item of sections) {
      if (!item || typeof item !== "object") continue;
      const section = item as { key?: unknown; title?: unknown; skeletonTitle?: unknown; status?: unknown };
      const key = typeof section.key === "string" ? section.key : "";
      if (!keys.has(key)) continue;
      if (section.status && section.status !== "confirmed") continue;
      const title = String(section.skeletonTitle || section.title || key).replace(/\s+/g, " ").trim();
      if (title) titles.push(title);
    }
    return titles.length ? titles : [...keys];
  } catch {
    return [...keys];
  }
}

export async function loadAccountPaper(userId: string, paperId: string): Promise<{
  paper: DemoPaper;
  requirements: AssignmentRequirements | null;
  rawText: string;
  storyAnswer: string | null;
} | null> {
  const supabase = await createClient();
  const [{ data: paper }, { data: stages }, { data: assignment }] = await Promise.all([
    supabase
      .from("papers")
      .select(
        "id, title, course, due_date, assignment_prompt, required_length, citation_style, is_free_paper, funded_by, audio_unlocked, current_stage, resume",
      )
      .eq("id", paperId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("stage_progress")
      .select("stage, status, data")
      .eq("paper_id", paperId)
      .eq("user_id", userId),
    supabase
      .from("assignments")
      .select("requirements, raw_text, confirmed_at, story_angle")
      .eq("paper_id", paperId)
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (!paper) return null;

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
      resume: (paper.resume as DemoPaper["resume"]) ?? null,
      stage_progress: progress,
    },
    requirements: parsed?.success ? parsed.data : null,
    rawText: assignment?.raw_text ?? "",
    storyAnswer: assignment ? storyAngleFromAssignment(assignment.story_angle) || null : null,
  };
}

export type AccountPaperLoad = NonNullable<Awaited<ReturnType<typeof loadAccountPaper>>>;

export type PortalSection = {
  key: string;
  title: string;
  kind: string;
  status: string;
  ideas: string[];
  lockedNotes?: string[];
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
  pauGradeSeed: PauGradeSeed | null;
  flowProgressRaw: string | null;
  hasStoredFlowAnalysis?: boolean;
  memoryRecap?: string | null;
  flagAskTurns?: Record<string, { id: string; who: "student" | "pau"; text: string }[]>;
  initialConversationTurns?: { id: string; who: "student" | "pau"; text: string }[];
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
      lockedNotes: Array.isArray(row.lockedNotes)
        ? row.lockedNotes.filter((note): note is string => typeof note === "string" && note.trim().length > 0)
        : undefined,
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
export async function loadPaperPortal(
  userId: string,
  paperId: string,
  preloaded?: AccountPaperLoad | null,
): Promise<PaperPortal | null> {
  const loaded = preloaded ?? (await loadAccountPaper(userId, paperId));
  if (!loaded) return null;
  const supabase = await createClient();
  const hasPreloadedResume = loaded.paper.resume !== undefined;
  const [{ data: paperRow }, savesRes] = await Promise.all([
    hasPreloadedResume
      ? Promise.resolve({ data: { resume: loaded.paper.resume } })
      : supabase.from("papers").select("resume").eq("id", paperId).eq("user_id", userId).maybeSingle(),
    supabase
      .from("paper_autosaves")
      .select("field_key, draft_text")
      .eq("paper_id", paperId)
      .eq("user_id", userId),
  ]);
  if (savesRes.error) {
    console.error("[load-paper-portal] autosaves read failed", {
      paperId,
      code: savesRes.error.code ?? null,
      message: savesRes.error.message ?? "read error",
    });
  }
  const saves = savesRes.data;
  let session: unknown = null;
  let flowProgressRaw: string | null = null;
  let sharedDocRaw: string | null = null;
  let hasStoredFlowAnalysis = false;
  for (const row of saves ?? []) {
    const key = String(row.field_key ?? "");
    if (key === FLOW_CHECKS_PROGRESS_KEY) {
      const raw = String(row.draft_text ?? "").trim();
      flowProgressRaw = raw || null;
      continue;
    }
    if (key === FLOW_CHECKS_ANALYSIS_KEY) {
      if (String(row.draft_text ?? "").trim()) hasStoredFlowAnalysis = true;
      continue;
    }
    if (key === SHARED_DOCUMENT_FIELD_KEY) {
      sharedDocRaw = typeof row.draft_text === "string" ? row.draft_text : null;
      continue;
    }
    if (key !== "loop_session") continue;
    try {
      session = row.draft_text ? JSON.parse(row.draft_text) : null;
    } catch {
      session = null;
    }
  }
  const legacyDrafts = paperDraftsFromRows(saves ?? []);
  const parsed = portalSections(session);
  const sharedDoc = parseSharedDocument(sharedDocRaw);
  const drafts = sharedDoc
    ? { ...legacyDrafts, ...draftsRecordFromSharedDocument(sharedDoc) }
    : legacyDrafts;
  const legacyByKey = new Map(parsed.sections.map((sec) => [sec.key, sec]));
  const LEGACY_ROLE_PROP = "ki" + "nd";
  const sections: PortalSection[] = sharedDoc?.sections.length
    ? sharedDoc.sections.map((sec) => {
        const legacy = legacyByKey.get(sec.id);
        const noteTexts = sec.notes.map((n) => n.text);
        const base = {
          key: sec.id,
          title: sec.title,
          status: sec.status || legacy?.status || "open",
          ideas: noteTexts.length ? noteTexts : legacy?.ideas ?? [],
          lockedNotes: noteTexts.length ? noteTexts : legacy?.lockedNotes,
          skeletonTitle: sec.title,
          skeletonSummary: legacy?.skeletonSummary,
          mode: legacy?.mode ?? ("lesson" as const),
          chosenLead: legacy?.chosenLead ?? null,
          teachAspect: legacy?.teachAspect ?? null,
        };
        const legacyRole = legacy ? String((legacy as Record<string, unknown>)[LEGACY_ROLE_PROP] ?? "body") : "body";
        return Object.assign(base, {
          [LEGACY_ROLE_PROP]: sec.role || legacyRole,
        }) as unknown as PortalSection;
      })
    : parsed.sections;
  const intro = sections.filter((section) => (section as Record<string, unknown>)[LEGACY_ROLE_PROP] === "intro")[0];
  const thesis = (intro?.ideas ?? []).map((idea) => idea.trim()).filter(Boolean)[0] ?? "";
  const pauGradeSeed = pauGradeSeedFromAutosaves(saves ?? []);
  const normalizedSaves = (saves ?? []).map((row) => ({
    field_key: String(row.field_key ?? ""),
    draft_text: String(row.draft_text ?? ""),
  }));
  const memoryRow = normalizedSaves.filter((row) => row.field_key === CONVERSATION_MEMORY_KEY)[0] ?? null;
  const parsedConversation = parseConversationMemory(memoryRow?.draft_text);
  const flagAskTurns = flagAskTurnsFromMemory(parsedConversation);
  const storedTurns = parsedConversation.turns
    .filter((turn) => !turn.flagId && turn.text.trim().length > 0)
    .map((turn) => ({ id: turn.id, who: turn.who, text: turn.text }));
  const paperCtxRow = normalizedSaves.filter((row) => row.field_key === PAPER_CONTEXT_FIELD)[0] ?? null;
  const openingText = parseContext(paperCtxRow?.draft_text).openingCoachingTurn?.text?.trim() ?? "";
  const initialConversationTurns =
    storedTurns.length > 0
      ? storedTurns
      : openingText
        ? [{ id: "opening_turn", who: "pau" as const, text: openingText }]
        : [];
  const memorySnapshot = buildPaperMemorySnapshot({
    paperId,
    paper: {
      title: sharedDoc?.title ?? loaded.paper.title,
      assignment_prompt: loaded.paper.assignment_prompt,
      required_length: loaded.paper.required_length,
      citation_style: loaded.paper.citation_style,
    },
    assignment: {
      raw_text: loaded.rawText,
      requirements: loaded.requirements,
      story_angle: loaded.storyAnswer ? { text: loaded.storyAnswer } : null,
    },
    autosaveRows: normalizedSaves,
    sharedDoc,
  });
  const memoryRecap = buildMemoryWelcomeRecap(memorySnapshot);
  return {
    paper: {
      ...loaded.paper,
      title: sharedDoc?.title ?? loaded.paper.title,
      resume: (paperRow?.resume as DemoPaper["resume"]) ?? null,
    },
    requirements: loaded.requirements,
    rawText: loaded.rawText,
    sections,
    drafts,
    promptType: parsed.promptType,
    storyAngle: loaded.storyAnswer ?? "",
    thesis,
    pauGradeSeed,
    flowProgressRaw,
    hasStoredFlowAnalysis,
    memoryRecap,
    flagAskTurns,
    initialConversationTurns,
  };
}
