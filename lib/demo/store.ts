import { localUser, readScoped, writeScoped } from "@/lib/local/user-scope";
import type { ResumePointer } from "@/lib/papers/resume";
import { parseSharedDocument, type SharedPaperDocument } from "@/lib/papers/shared-document";
import type { StyleMetrics } from "@/lib/style/metrics";

export type StageStatus =
  | "locked"
  | "in_progress"
  | "complete";

export interface StageProgressRow {
  stage: number;
  status: StageStatus;
}

export function defaultStageRows(): StageProgressRow[] {
  return [1, 2, 3, 4, 5, 6].map((num) => ({
    stage: num,
    status: num === 1 ? "in_progress" : "locked",
  }));
}

export type DemoProfile = {
  free_paper_used: boolean;
  paper_credits: number;
  email: string;
  display_name: string;
};

export type DemoPaper = {
  id: string;
  title: string | null;
  course: string | null;
  due_date: string | null;
  assignment_prompt: string | null;
  required_length: string | null;
  citation_style: string | null;
  is_free_paper: boolean;
  funded_by: "single" | "pack3" | "audio" | null;
  audio_unlocked: boolean;
  current_stage: number;
  resume?: ResumePointer | null;
  stage_progress: {
    stage: number;
    status: "locked" | "in_progress" | "complete";
    data: Record<string, unknown>;
  }[];
  style_profile?: StyleMetrics & { raw_sample: string };
};

export type DemoPurchase = {
  id: string;
  kind: "single" | "pack3" | "audio";
  amount_cents: number;
  status: "pending" | "paid" | "failed" | "refunded";
  created_at: string;
};

// Scoped per user like all local data (lib/local/user-scope). Only the demo
// session may adopt the old browser-wide copies; a signed-in account never does.
const PROFILE_KEY = "demo-profile";
const PAPERS_KEY = "demo-papers";
const PURCHASES_KEY = "demo-purchases";
const LEGACY: Record<string, string> = {
  [PROFILE_KEY]: "rw_demo_profile",
  [PAPERS_KEY]: "rw_demo_papers",
  [PURCHASES_KEY]: "rw_demo_purchases",
};
function getItem(name: string): string | null {
  const u = localUser();
  return readScoped(name, u === "demo" || u === "anon" ? LEGACY[name] : undefined);
}
function setItem(name: string, value: string) {
  writeScoped(name, value);
}

function canUseStorage() {
  return typeof window !== "undefined";
}

export function getDemoProfile(): DemoProfile {
  if (!canUseStorage()) {
    return {
      free_paper_used: false,
      paper_credits: 0,
      email: "demo@retainwrite.com",
      display_name: "Demo Student",
    };
  }
  const raw = getItem(PROFILE_KEY);
  if (!raw) {
    const profile: DemoProfile = {
      free_paper_used: false,
      paper_credits: 0,
      email: "demo@retainwrite.com",
      display_name: "Demo Student",
    };
    setItem(PROFILE_KEY, JSON.stringify(profile));
    return profile;
  }
  return JSON.parse(raw) as DemoProfile;
}

export function saveDemoProfile(profile: DemoProfile) {
  if (!canUseStorage()) return;
  setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function listDemoPapers(): DemoPaper[] {
  if (!canUseStorage()) return [];
  const raw = getItem(PAPERS_KEY);
  return raw ? (JSON.parse(raw) as DemoPaper[]) : [];
}

export function saveDemoPapers(papers: DemoPaper[]) {
  if (!canUseStorage()) return;
  setItem(PAPERS_KEY, JSON.stringify(papers));
}

export function getDemoPaper(id: string): DemoPaper | undefined {
  return listDemoPapers().find((p) => p.id === id);
}

export function upsertDemoPaper(paper: DemoPaper) {
  const papers = listDemoPapers();
  const idx = papers.findIndex((p) => p.id === paper.id);
  if (idx >= 0) papers[idx] = paper;
  else papers.unshift(paper);
  saveDemoPapers(papers);
}

export function createDemoPaper(opts?: {
  funded_by?: DemoPaper["funded_by"];
  is_free_paper?: boolean;
  audio_unlocked?: boolean;
}): DemoPaper {
  const paper: DemoPaper = {
    id: crypto.randomUUID(),
    title: null,
    course: null,
    due_date: null,
    assignment_prompt: null,
    required_length: null,
    citation_style: null,
    is_free_paper: opts?.is_free_paper ?? false,
    funded_by: opts?.funded_by ?? null,
    audio_unlocked: opts?.audio_unlocked ?? false,
    current_stage: 1,
    stage_progress: defaultStageRows().map((row) => ({
      ...row,
      data: {},
    })),
  };
  upsertDemoPaper(paper);
  return paper;
}

export function listDemoPurchases(): DemoPurchase[] {
  if (!canUseStorage()) return [];
  const raw = getItem(PURCHASES_KEY);
  return raw ? (JSON.parse(raw) as DemoPurchase[]) : [];
}

export function addDemoPurchase(purchase: DemoPurchase) {
  if (!canUseStorage()) return;
  const list = listDemoPurchases();
  list.unshift(purchase);
  setItem(PURCHASES_KEY, JSON.stringify(list));
}

function demoSharedDocKey(paperId: string): string {
  return `shared-doc:${paperId}`;
}

export function readDemoSharedDocument(paperId: string): SharedPaperDocument | null {
  if (!canUseStorage()) return null;
  const raw = readScoped(demoSharedDocKey(paperId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { document?: unknown } | SharedPaperDocument;
    if (parsed && typeof parsed === "object" && "document" in parsed && parsed.document) {
      return parseSharedDocument(JSON.stringify(parsed.document));
    }
    return parseSharedDocument(raw);
  } catch {
    return null;
  }
}

export function writeDemoSharedDocument(paperId: string, doc: SharedPaperDocument): void {
  if (!canUseStorage()) return;
  writeScoped(demoSharedDocKey(paperId), JSON.stringify({ document: doc, revisions: [], pendingOps: [] }));
  if (doc.title && doc.title.trim()) {
    const existing = getDemoPaper(paperId);
    if (existing && existing.title !== doc.title) {
      upsertDemoPaper({ ...existing, title: doc.title });
    }
  }
}
