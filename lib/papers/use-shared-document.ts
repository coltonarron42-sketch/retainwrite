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

const AUTO_SAVE_DEBOUNCE_MS = 600;
const MAX_OPS_PER_PATCH = 50;
const RETRY_DELAY_MS = 2000;
const SAVE_RETRYING_ERROR = "Not saved yet; retrying automatically.";
const SAVE_REJECTED_ERROR =
  "That change wasn't saved. Your text is still on screen; edit it again to retry.";

type QueuedSharedDocumentOp = SharedDocumentOp & { opId?: string };

type SharedDocSnapshot = {
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  pendingOps: QueuedSharedDocumentOp[];
  demoMode: boolean;
  hydrated: boolean;
  saving: boolean;
  saveError: string | null;
  queuedSeq: number;
  ackedSeq: number;
};

type StoredEnvelope = {
  document: SharedPaperDocument;
  revisions: SharedDocumentRevision[];
  pendingOps: QueuedSharedDocumentOp[];
};

function makeClientOpId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `op_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  return `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function ensureQueuedOp(op: QueuedSharedDocumentOp): QueuedSharedDocumentOp {
  if (typeof op.opId === "string" && op.opId.trim().length > 0) {
    return op;
  }
  return { ...op, opId: makeClientOpId() };
}

function stripClientOpId(op: QueuedSharedDocumentOp): SharedDocumentOp {
  const clean: Record<string, unknown> = { ...op };
  delete clean.opId;
  return clean as SharedDocumentOp;
}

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
    const rawPending = Array.isArray(parsed?.pendingOps)
      ? (parsed.pendingOps as QueuedSharedDocumentOp[])
      : [];
    const pendingOps = rawPending.map(ensureQueuedOp);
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

function getOrCreateEntry(paperId: string, demoMode?: boolean): SharedDocSnapshot {
  const existing = entries.get(paperId);
  if (existing) {
    if (demoMode !== undefined && existing.demoMode !== demoMode) {
      const updated = { ...existing, demoMode };
      entries.set(paperId, updated);
      return updated;
    }
    return existing;
  }
  const isDemo = Boolean(demoMode);
  const local = readLocalEnvelope(paperId);
  const restoredPending = isDemo ? [] : (local?.pendingOps ?? []);
  const entry: SharedDocSnapshot = {
    document: local?.document ?? createEmptySharedDocument(paperId),
    revisions: local?.revisions ?? [],
    pendingOps: restoredPending,
    demoMode: isDemo,
    hydrated: isDemo,
    saving: false,
    saveError: null,
    queuedSeq: restoredPending.length,
    ackedSeq: 0,
  };
  entries.set(paperId, entry);
  return entry;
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
    actor?: DocumentActor;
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
    actor: seed.actor ?? "student",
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

  const taggedOps = ops.map((op) => ensureQueuedOp(op));
  const nextPending = demoMode ? [] : [...entry.pendingOps, ...taggedOps];
  const nextQueuedSeq = entry.queuedSeq + ops.length;
  const nextAckedSeq = demoMode ? nextQueuedSeq : entry.ackedSeq;
  const nextEntry: SharedDocSnapshot = {
    ...entry,
    document: applied.document,
    revisions: applied.revisions,
    pendingOps: nextPending,
    saveError: null,
    queuedSeq: nextQueuedSeq,
    ackedSeq: nextAckedSeq,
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

function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 408 || status === 409 || status === 429;
}

function scheduleRetryFlush(paperId: string): void {
  const priorTimer = timers.get(paperId);
  if (priorTimer) clearTimeout(priorTimer);
  timers.set(
    paperId,
    setTimeout(() => {
      timers.delete(paperId);
      void flushSharedDocument(paperId);
    }, RETRY_DELAY_MS),
  );
}

const refreshStarted = new Map<string, number>();
const refreshApplied = new Map<string, number>();

function installServerDocument(paperId: string, serverDoc: SharedPaperDocument, seq: number): void {
  const latest = entries.get(paperId);
  if (!latest) return;
  let nextDoc = serverDoc;
  if (latest.pendingOps.length > 0) {
    const replayed = applyDocumentPatch({
      current: nextDoc,
      revisions: latest.revisions,
      baseVersion: nextDoc.version,
      actor: "student",
      ops: latest.pendingOps,
    });
    if (replayed.ok) nextDoc = replayed.document;
  }
  // A slower, older response must never roll back a newer Skeleton (P2 #442).
  if (seq < (refreshApplied.get(paperId) ?? 0)) return;
  refreshApplied.set(paperId, seq);
  const synced: SharedDocSnapshot = {
    ...latest,
    document: nextDoc,
    hydrated: true,
  };
  entries.set(paperId, synced);
  writeLocalEnvelope(paperId, synced);
  notify();
}

async function refreshDocumentFromServer(paperId: string): Promise<void> {
  const seq = (refreshStarted.get(paperId) ?? 0) + 1;
  refreshStarted.set(paperId, seq);
  try {
    const res = await fetch(`/api/papers/${paperId}/document`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean; document?: SharedPaperDocument };
    if (!data?.document) return;
    installServerDocument(paperId, data.document, seq);
  } catch {
    // Keep current error state if offline.
  }
}

/** Shows the document a coach turn returned right away, with no second request (P3: captures render from the turn response). */
export function applyServerDocument(paperId: string, serverDoc: SharedPaperDocument): void {
  if (!paperId || !serverDoc) return;
  const entry = getOrCreateEntry(paperId, false);
  if (entry.demoMode) return;
  const seq = (refreshStarted.get(paperId) ?? 0) + 1;
  refreshStarted.set(paperId, seq);
  installServerDocument(paperId, serverDoc, seq);
}

export async function refreshSharedDocument(paperId: string): Promise<void> {
  if (!paperId) return;
  const entry = getOrCreateEntry(paperId, false);
  if (entry.demoMode) return;
  hydratedStarted.add(paperId);
  await refreshDocumentFromServer(paperId);
}

async function runFlush(paperId: string, keepalive: boolean): Promise<boolean> {
  const first = entries.get(paperId);
  if (!first || first.demoMode || first.pendingOps.length === 0) {
    const existingTimer = timers.get(paperId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timers.delete(paperId);
    }
    return true;
  }

  let serverBaseVersion = Math.max(0, first.document.version - first.pendingOps.length);

  while (true) {
    const existingTimer = timers.get(paperId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timers.delete(paperId);
    }
    const current = entries.get(paperId);
    if (!current || current.demoMode || current.pendingOps.length === 0) {
      return true;
    }

    const batch = current.pendingOps.slice(0, MAX_OPS_PER_PATCH).map(ensureQueuedOp);
    const remaining = current.pendingOps.slice(MAX_OPS_PER_PATCH);
    const wireOps = batch.map(stripClientOpId);
    const opIds = batch.map((op) => op.opId!);
    const batchEndSeq = current.queuedSeq - remaining.length;
    const baseVersion = serverBaseVersion;
    const inProgress: SharedDocSnapshot = {
      ...current,
      pendingOps: remaining,
      saving: true,
      saveError: null,
    };
    entries.set(paperId, inProgress);
    writeLocalEnvelope(paperId, inProgress);
    notify();

    try {
      const res = await fetch(`/api/papers/${paperId}/document`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseVersion,
          actor: "student",
          ops: wireOps,
          opIds,
        }),
        keepalive,
      });
      if (!res.ok) {
        const latest = entries.get(paperId);
        if (isRetryableStatus(res.status)) {
          if (latest) {
            const restored: SharedDocSnapshot = {
              ...latest,
              pendingOps: [...batch, ...latest.pendingOps],
              saving: false,
              saveError: SAVE_RETRYING_ERROR,
            };
            entries.set(paperId, restored);
            writeLocalEnvelope(paperId, restored);
            notify();
          }
          if (!keepalive) scheduleRetryFlush(paperId);
          return false;
        }
        if (latest) {
          const rejected: SharedDocSnapshot = {
            ...latest,
            saving: false,
            saveError: SAVE_REJECTED_ERROR,
          };
          entries.set(paperId, rejected);
          writeLocalEnvelope(paperId, rejected);
          notify();
        }
        await refreshDocumentFromServer(paperId);
        return false;
      }

      const data = (await res.json()) as {
        ok?: boolean;
        duplicate?: boolean;
        document?: SharedPaperDocument;
        version?: number;
      };
      const latest = entries.get(paperId);
      if (!latest) return true;

      if (data?.ok !== true) {
        let reconciledDoc = data.document ?? latest.document;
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
        const rejected: SharedDocSnapshot = {
          ...latest,
          document: reconciledDoc,
          saving: false,
          saveError: SAVE_REJECTED_ERROR,
          hydrated: true,
        };
        entries.set(paperId, rejected);
        writeLocalEnvelope(paperId, rejected);
        notify();
        if (!data.document) {
          await refreshDocumentFromServer(paperId);
        }
        return false;
      }

      const confirmedVersion =
        typeof data.document?.version === "number"
          ? data.document.version
          : typeof data.version === "number"
            ? data.version
            : baseVersion + 1;
      serverBaseVersion = confirmedVersion;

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
      const hasMore = latest.pendingOps.length > 0;
      const done: SharedDocSnapshot = {
        ...latest,
        document: reconciledDoc,
        saving: hasMore,
        saveError: null,
        hydrated: true,
        ackedSeq: Math.max(latest.ackedSeq, batchEndSeq),
      };
      entries.set(paperId, done);
      writeLocalEnvelope(paperId, done);
      notify();
      if (!hasMore) return true;
    } catch {
      const latest = entries.get(paperId);
      if (latest) {
        const restored: SharedDocSnapshot = {
          ...latest,
          pendingOps: [...batch, ...latest.pendingOps],
          saving: false,
          saveError: SAVE_RETRYING_ERROR,
        };
        entries.set(paperId, restored);
        writeLocalEnvelope(paperId, restored);
        notify();
      }
      if (!keepalive) scheduleRetryFlush(paperId);
      return false;
    }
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

async function hydrateSharedDocument(paperId: string): Promise<void> {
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
  const demoOpt = opts?.demoMode;
  const demoMode = Boolean(demoOpt);
  const skipFetch = Boolean(opts?.skipFetch);

  const snapshot = useSyncExternalStore(
    subscribe,
    () => getOrCreateEntry(paperId, demoOpt),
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
      queuedSeq: 0,
      ackedSeq: 0,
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
  refreshStarted.clear();
  refreshApplied.clear();
  ssrCache.clear();
  notify();
}
