"use client";

import { useEffect, useSyncExternalStore } from "react";

/** Active Edit-with-Pau focus: one sentence in one section. */
export type SkeletonPauHandoff = {
  paperId: string;
  sectionKey: string;
  sectionTitle: string;
  sentenceIndex: number;
  sentenceText: string;
  /** Section prose at handoff time (for replace + undo context). */
  sectionProse: string;
  /** Unsaved text carried from the Skeleton edit box into the composer. */
  composerSeed: string;
};

export const PAU_HANDOFF_EVENT = "rw:skeleton-pau-handoff";

const store = new Map<string, SkeletonPauHandoff>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function publishSkeletonPauHandoff(handoff: SkeletonPauHandoff | null) {
  if (handoff) store.set(handoff.paperId, handoff);
  else {
    for (const key of [...store.keys()]) store.delete(key);
  }
  emit();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PAU_HANDOFF_EVENT, { detail: handoff }));
  }
}

export function clearSkeletonPauHandoff(paperId: string) {
  if (!store.has(paperId)) return;
  store.delete(paperId);
  emit();
}

export function readSkeletonPauHandoff(paperId: string): SkeletonPauHandoff | null {
  return store.get(paperId) ?? null;
}

export function useSkeletonPauHandoff(paperId: string): SkeletonPauHandoff | null {
  return useSyncExternalStore(subscribe, () => store.get(paperId) ?? null, () => null);
}

export function skeletonHandSectionHref(paperId: string, sectionKey: string, paperStage: number): string {
  const stage = Math.max(2, Math.min(6, paperStage || 2));
  return `/app/papers/${paperId}/stage/${stage}?skeletonSection=${encodeURIComponent(sectionKey)}`;
}