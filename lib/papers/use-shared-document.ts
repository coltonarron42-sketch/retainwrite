"use client";

import { useEffect, useSyncExternalStore } from "react";
import { readScoped, writeScoped } from "@/lib/local/user-scope";
import { writeDemoSharedDocument } from "@/lib/demo/store";
import type { DraftSentenceRecord } from "@/lib/papers/sentence-records";
import {
  applyDocumentPatch,
  createEmptySharedDocument,
  parseSharedDocument,
  type DocumentActor,
  type SharedDocumentOp,
  type SharedDocumentRevision,
  type SharedPaperDocument,
} from "@/lib/papers/shared-document";

export const AUTO_SAVE_DEBOUNCE_MS = 600;

export type SharedDocSnapshot = {
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  pendingOps: SharedDocumentOp[];
  demoMode: boolean;
  hydrated: boolean;
  saving: boolean;
  saveError: string | null;
};

type StoredEnvelope = {
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  pendingOps: SharedDocumentOp[];
};

const entries = new Map<string, SharedDocSnapshot>();
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Map<string, Promise<boolean>>();
const hydratedStarted = new Set<string>();
let lifecycleBound = false;

function notify() {
  for (const fn of listeners) fn();
}

function localKey(paperId: string): string {
  return `shared-doc:${paperId}`;
}

function canUseLocalStorage(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.localStorage !== "undefined";
}

function readLocalEnvelope(paperId: string): StoredEnvelope | null {
  if (!canUseLocalStorage()) return null;
  try {
    const raw = readScoped(localKey(paperId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope>;
    const doc = parseSharedDocument(parsed?.document ? JSON.stringify(parsed.document) : raw);
    if (!doc) return null;
    const revisions = Array.isArray(parsed?.revisions) ? parsed.revisions : [];
    const pendingOps = Array.isArray(parsed?.pendingOps) ? parsed.pendingOps : [];
    return { document: doc, revisions, pendingOps };
  } catch {
    return null;
  }
}

function writeLocalEnvelope(paperId: string, entry: SharedDocSnapshot): void {
  if (!canUseLocalStorage()) return;
  try {
    if (entry.demoMode) {
      writeDemoSharedDocument(paperId, entry.document);
      writeScoped(
        localKey(paperId),
        JSON.stringify({
          document: entry.document,
          revisions: entry.revisions,
          pendingOps: [],
        }),
      );
      return;
    }
    writeScoped(
      localKey(paperId),
      JSON.stringify({
        document: entry.document,
        revisions: entry.revisions,
        pendingOps: entry.pendingOps,
      }),
    );
  } catch {
    // Storage quota or private mode; keep in-memory state.
  }
}

function ensureLifecycleListeners(): void {
  if (lifecycleBound || typeof globalThis === "undefined") return;
  if (typeof globalThis.addEventListener !== "function") return;
  lifecycleBound = true;
  const flushAll = () => {
    for (const [paperId, entry] of entries) {
      if (!entry.demoMode && entry.pendingOps.length > 0) {
        void flushSharedDocument(paperId, { keepalive: true });
      }
    }
  };
  globalThis.addEventListener("pagehide", flushAll);
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushAll();
    });
  }
}

function getOrCreateEntry(paperId: string, demoMode = false): SharedDocSnapshot {
  const existing = entries.get(paperId);
  if (existing) {
    if (existing.demoMode !== demoMode) {
      const updated = { ...existing, demoMode };
      entries.set(paperId, updated);
      return updated;
    }
    return existing;
  }
  const local = readLocalEnvelope(paperId);
  const entry: SharedDocSnapshot = {
    document: local?.document ?? createEmptySharedDocument(paperId),
    revisions: local?.revisions ?? [],
    pendingOps: demoMode ? [] : (local?.pendingOps ?? []),
    demoMode,
    hydrated: demoMode,
    saving: false,
    saveError: null,
  };
  entries.set(paperId, entry);
  return entry;
}

export function getSharedDocumentSnapshot(paperId: string, demoMode = false): SharedDocSnapshot {
  return getOrCreateEntry(paperId, demoMode);
}

function isStructuralOp(op: SharedDocumentOp): boolean {
  return (
    op.type === "add_section" ||
    op.type === "delete_section" ||
    op.type === "reorder_sections" ||
    op.type === "rename_section" ||
    op.type === "restore_revision"
  );
}

export function seedSharedDocument(
  paperId: string,
  seed: {
    title?: string | null;
    sections?: {
      id: string;
      title: string;
      role?: string;
      status?: string;
      prose?: string;
      notes?: string[];
    }[];
    sentenceRecords?: Record<string, DraftSentenceRecord[]>;
    demoMode?: boolean;
  },
): SharedPaperDocument {
  const entry = getOrCreateEntry(paperId, Boolean(seed.demoMode));
  if (entry.document.sections.length > 0 || entry.pendingOps.length > 0) {
    return entry.document;
  }
  const ops: SharedDocumentOp[] = [];
  if (seed.title && !entry.document.title) {
    ops.push({ type: "set_title", title: seed.title });
  }
  for (const sec of seed.sections ?? []) {
    ops.push({
      type: "add_section",
      id: sec.id,
      title: sec.title,
      role: sec.role ?? "body",
      status: sec.status ?? "open",
    });
    if (sec.notes?.length) {
      ops.push({
        type: "set_section_notes",
        sectionId: sec.id,
        notes: sec.notes.map((text, pos) => ({ id: `note_${sec.id}_${pos}`, text })),
      });
    }
    if (sec.prose?.trim()) {
      ops.push({
        type: "set_section_prose",
        sectionId: sec.id,
        prose: sec.prose,
      });
    }
  }
  if (!ops.length) return entry.document;
  const applied = applyDocumentPatch({
    current: entry.document,
    revisions: entry.revisions,
    baseVersion: entry.document.version,
    actor: "student",
    ops,
  });
  if (!applied.ok) return entry.document;
  const now = applied.document.updatedAt;
  const sectionsWithLinks = applied.document.sections.map((sec) => {
    const recs = seed.sentenceRecords?.[sec.id];
    if (!recs?.length) return sec;
    return {
      ...sec,
      sentences: recs
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((r, pos) => ({
          id: r.id,
          text: r.text,
          order: pos,
          sourceIdeaIds: [...r.sourceIdeaIds],
          updatedAt: now,
          updatedBy: "student" as const,
        })),
    };
  });
  const nextDoc: SharedPaperDocument = {
    ...applied.document,
    sections: sectionsWithLinks,
    version: entry.document.version,
  };
  const nextEntry: SharedDocSnapshot = {
    ...entry,
    document: nextDoc,
  };
  entries.set(paperId, nextEntry);
  writeLocalEnvelope(paperId, nextEntry);
  notify();
  return nextDoc;
}

export function applySharedDocumentOps(
  paperId: string,
  ops: SharedDocumentOp[],
  opts?: { actor?: DocumentActor; demoMode?: boolean; immediate?: boolean },
): SharedPaperDocument {
  ensureLifecycleListeners();
  const demoMode = opts?.demoMode ?? entries.get(paperId)?.demoMode ?? false;
  const entry = getOrCreateEntry(paperId, demoMode);
  if (!ops.length) return entry.document;

  const actor = opts?.actor ?? "student";
  const applied = applyDocumentPatch({
    current: entry.document,
    revisions: entry.revisions,
    baseVersion: entry.document.version,
    actor,
    ops,
  });

  if (!applied.ok) {
    return entry.document;
  }

  const nextPending = demoMode ? [] : [...entry.pendingOps, ...ops];
  const nextEntry: SharedDocSnapshot = {
    ...entry,
    document: applied.document,
    revisions: applied.revisions,
    pendingOps: nextPending,
    saveError: null,
  };
  entries.set(paperId, nextEntry);
  writeLocalEnvelope(paperId, nextEntry);
  notify();

  if (!demoMode) {
    const shouldFlushNow = opts?.immediate === true || ops.some(isStructuralOp);
    if (shouldFlushNow) {
      void flushSharedDocument(paperId);
    } else {
      const priorTimer = timers.get(paperId);
      if (priorTimer) clearTimeout(priorTimer);
      timers.set(
        paperId,
        setTimeout(() => {
          timers.delete(paperId);
          void flushSharedDocument(paperId);
        }, AUTO_SAVE_DEBOUNCE_MS),
      );
    }
  }

  return applied.document;
}

async function runFlush(paperId: string, keepalive: boolean): Promise<boolean> {
  const existingTimer = timers.get(paperId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    timers.delete(paperId);
  }
  const current = entries.get(paperId);
  if (!current || current.demoMode || current.pendingOps.length === 0) {
    return true;
  }

  const batch = [...current.pendingOps];
  const baseVersion = Math.max(0, current.document.version - batch.length);
  const cleared: SharedDocSnapshot = {
    ...current,
    pendingOps: [],
    saving: true,
    saveError: null,
  };
  entries.set(paperId, cleared);
  writeLocalEnvelope(paperId, cleared);
  notify();

  try {
    const res = await fetch(`/api/papers/${paperId}/document`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseVersion,
        actor: "student",
        ops: batch,
      }),
      keepalive,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as { ok?: boolean; document?: SharedPaperDocument };
    const latest = entries.get(paperId);
    if (!latest) return true;
    let reconciledDoc = data.document ?? latest.document;
    // Replay any ops typed while the PATCH was in flight so live typing is never clobbered.
    if (latest.pendingOps.length > 0) {
      const replayed = applyDocumentPatch({
        current: reconciledDoc,
        revisions: latest.revisions,
        baseVersion: reconciledDoc.version,
        actor: "student",
        ops: latest.pendingOps,
      });
      if (replayed.ok) reconciledDoc = replayed.document;
    }
    const done: SharedDocSnapshot = {
      ...latest,
      document: reconciledDoc,
      saving: false,
      saveError: null,
      hydrated: true,
    };
    entries.set(paperId, done);
    writeLocalEnvelope(paperId, done);
    notify();
    if (done.pendingOps.length > 0) {
      void flushSharedDocument(paperId);
    }
    return true;
  } catch {
    const latest = entries.get(paperId);
    if (latest) {
      const restored: SharedDocSnapshot = {
        ...latest,
        pendingOps: [...batch, ...latest.pendingOps],
        saving: false,
        saveError: "Saved locally; will sync automatically.",
      };
      entries.set(paperId, restored);
      writeLocalEnvelope(paperId, restored);
      notify();
    }
    return false;
  }
}

export function flushSharedDocument(
  paperId: string,
  opts?: { keepalive?: boolean },
): Promise<boolean> {
  const keepalive = Boolean(opts?.keepalive);
  const active = inFlight.get(paperId);
  if (active) {
    const chained = active.then(() => runFlush(paperId, keepalive));
    inFlight.set(paperId, chained);
    void chained.finally(() => {
      if (inFlight.get(paperId) === chained) inFlight.delete(paperId);
    });
    return chained;
  }
  const run = runFlush(paperId, keepalive);
  inFlight.set(paperId, run);
  void run.finally(() => {
    if (inFlight.get(paperId) === run) inFlight.delete(paperId);
  });
  return run;
}

export async function hydrateSharedDocument(paperId: string): Promise<void> {
  const entry = getOrCreateEntry(paperId, false);
  if (entry.demoMode) return;
  try {
    const res = await fetch(`/api/papers/${paperId}/document`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; document?: SharedPaperDocument };
    if (!data?.document) return;
    const latest = entries.get(paperId) ?? entry;
    let nextDoc = data.document;
    let nextRevisions = latest.revisions;
    if (latest.pendingOps.length > 0) {
      // Student's unacknowledged local ops always replay on top of the latest server doc (student wins).
      const replayed = applyDocumentPatch({
        current: nextDoc,
        revisions: nextRevisions,
        baseVersion: nextDoc.version,
        actor: "student",
        ops: latest.pendingOps,
      });
      if (replayed.ok) {
        nextDoc = replayed.document;
        nextRevisions = replayed.revisions;
      }
    }
    const mergedEntry: SharedDocSnapshot = {
      ...latest,
      document: nextDoc,
      revisions: nextRevisions,
      hydrated: true,
    };
    entries.set(paperId, mergedEntry);
    writeLocalEnvelope(paperId, mergedEntry);
    notify();

    if (mergedEntry.pendingOps.length > 0) {
      void flushSharedDocument(paperId);
    }
  } catch {
    // Keep hydrated local mirror if offline.
  }
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useSharedDocument(
  paperId: string,
  opts?: { demoMode?: boolean; skipFetch?: boolean },
): SharedDocSnapshot {
  const demoMode = Boolean(opts?.demoMode);
  const skipFetch = Boolean(opts?.skipFetch);

  const snapshot = useSyncExternalStore(
    subscribe,
    () => getOrCreateEntry(paperId, demoMode),
    () => createEmptySnapshot(paperId, demoMode),
  );

  useEffect(() => {
    ensureLifecycleListeners();
    if (demoMode || skipFetch) return;
    if (hydratedStarted.has(paperId)) return;
    hydratedStarted.add(paperId);
    void hydrateSharedDocument(paperId);
  }, [paperId, demoMode, skipFetch]);

  return snapshot;
}

const ssrCache = new Map<string, SharedDocSnapshot>();
function createEmptySnapshot(paperId: string, demoMode: boolean): SharedDocSnapshot {
  const key = `${paperId}:${demoMode ? "1" : "0"}`;
  let snap = ssrCache.get(key);
  if (!snap) {
    snap = {
      document: createEmptySharedDocument(paperId),
      revisions: [],
      pendingOps: [],
      demoMode,
      hydrated: demoMode,
      saving: false,
      saveError: null,
    };
    ssrCache.set(key, snap);
  }
  return snap;
}

export function resetSharedDocumentStoreForTests(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  entries.clear();
  inFlight.clear();
  hydratedStarted.clear();
  ssrCache.clear();
  notify();
}
