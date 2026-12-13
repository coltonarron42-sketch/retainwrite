"use client";

// v3 Floating Skeleton dock: mounts the floating control and workspace panel over the shared paper document.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { OPEN_EVENT, useLiveSkeleton } from "@/lib/skeleton/live";
import {
  paperSections,
  resolveSkeletonRows,
  type PaperSection,
  type SkeletonWords,
} from "@/lib/skeleton/sections";
import { isPaperPastDrafting } from "@/lib/skeleton/living-model";
import {
  draftsRecordFromSharedDocument,
  sentenceRecordsFromSharedDocument,
} from "@/lib/papers/shared-document";
import {
  flushSharedDocument,
  refreshSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import { FloatingSkeletonControl } from "@/components/skeleton/floating-skeleton-control";
import { SkeletonWorkspacePanel } from "@/components/skeleton/skeleton-workspace-panel";
import {
  buildWorkspaceSections,
  deriveSkeletonOutlineExists,
  readLastSeenSignature,
  resolveControlVisualState,
  resolveSkeletonSyncStatus,
  skeletonContentSignature,
  writeLastSeenSignature,
} from "@/lib/skeleton/floating-state";
import type { DraftSentenceRecord } from "@/lib/papers/sentence-records";

type Props = {
  paperId: string;
  /** The stage page this is on. */
  stage: number;
  /** The paper's own stage (what's live). */
  paperStage: number;
  /** Demo papers have no account data to fetch. */
  demoMode?: boolean;
  /** The assignment asks for a title page. */
  titlePage?: boolean;
  /** Compatibility prop; SkeletonDock always mounts the v3 Floating Skeleton workspace. */
  surface?: "workspace";
  /** Controlled open state when hosted inside PaperChatBridge's desktop split. */
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  paperTitle?: string | null;
  desktopOverride?: boolean;
};

const BUILDING = "Building your skeleton…";

export function SkeletonDock({
  paperId,
  paperStage,
  demoMode = false,
  titlePage = false,
  open: controlledOpen,
  onOpenChange,
  paperTitle = null,
  desktopOverride,
}: Props) {
  const live = useLiveSkeleton(paperId);
  const shared = useSharedDocument(paperId, { demoMode });
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      setInternalOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const desktopLayout = useDesktopLayoutState(desktopOverride);
  const isDesktopWorkspace = desktopLayout.isDesktop;
  const [lastSeenSignature, setLastSeenSignature] = useState(() => readLastSeenSignature(paperId));
  const [initialSectionId, setInitialSectionId] = useState<string | null>(null);
  const tabRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const opening = useRef(false);

  const show = useCallback(() => {
    opening.current = false;
    setInitialSectionId(null);
    returnFocus.current = (document.activeElement as HTMLElement | null) ?? null;
    if (!demoMode) {
      void refreshSharedDocument(paperId);
    }
    setOpen(true);
  }, [demoMode, paperId, setOpen]);
  const close = useCallback(() => {
    void flushSharedDocument(paperId);
    setInitialSectionId(null);
    setOpen(false);
  }, [paperId, setOpen]);

  useEffect(() => {
    globalThis.addEventListener(OPEN_EVENT, show);
    return () => globalThis.removeEventListener(OPEN_EVENT, show);
  }, [show]);

  useEffect(() => {
    if (!open || demoMode) return;
    void refreshSharedDocument(paperId);
  }, [open, paperId, demoMode]);

  const sharedDrafts = useMemo(
    () => draftsRecordFromSharedDocument(shared.document),
    [shared.document],
  );
  const sharedRecords = useMemo(
    () => sentenceRecordsFromSharedDocument(shared.document),
    [shared.document],
  );
  const drafts = useMemo<Record<string, string>>(() => {
    if (shared.document.version > 0) {
      const merged: Record<string, string> = {
        ...(live?.drafts ?? {}),
        ...sharedDrafts,
      };
      for (const sec of shared.document.sections) {
        merged[sec.id] = sec.prose;
      }
      return merged;
    }
    return { ...sharedDrafts, ...(live?.drafts ?? {}) };
  }, [live?.drafts, shared.document.sections, shared.document.version, sharedDrafts]);
  const sentenceRecords = useMemo<Record<string, DraftSentenceRecord[]>>(() => {
    if (shared.document.version > 0) {
      const merged: Record<string, DraftSentenceRecord[]> = {
        ...(live?.sentenceRecords ?? {}),
        ...sharedRecords,
      };
      for (const sec of shared.document.sections) {
        merged[sec.id] = sharedRecords[sec.id] ?? [];
      }
      return merged;
    }
    return { ...sharedRecords, ...(live?.sentenceRecords ?? {}) };
  }, [
    live?.sentenceRecords,
    shared.document.sections,
    shared.document.version,
    sharedRecords,
  ]);
  const resumeScreen = live?.resumeScreen ?? null;
  const flowProgressRaw = live?.flowProgressRaw ?? null;
  const pastDrafting = useMemo(
    () =>
      isPaperPastDrafting({
        paperStage,
        resumeScreen,
        flowProgressRaw,
        drafts,
        sentenceRecords,
      }),
    [paperStage, resumeScreen, flowProgressRaw, drafts, sentenceRecords],
  );

  const view = live?.view ?? null;
  const liveWords = live?.words;
  const words = useMemo<SkeletonWords>(
    () => (liveWords && Object.keys(liveWords).length ? liveWords : {}),
    [liveWords],
  );
  const sessionKeys = live?.sessionKeys ?? null;
  const loopRows = live?.rows ?? null;
  const resolved = useMemo(
    () =>
      resolveSkeletonRows({
        loopRows,
        waiting: live?.waiting ?? null,
        paperStage,
        fallback: paperSections({ view, words, titlePage, sessionKeys }),
        fallbackWaiting: view
          ? null
          : (live?.waiting ??
            (paperStage >= 2
              ? BUILDING
              : "Share your assignment and I'll sketch your skeleton right away.")),
      }),
    [loopRows, live?.waiting, paperStage, view, words, titlePage, sessionKeys],
  );
  const sections = resolved.sections;

  const workspaceSections = useMemo(
    () =>
      buildWorkspaceSections({
        sharedDoc: shared.document,
        fallbackSections: sections,
        drafts,
        sentenceRecords,
        pastDrafting,
      }),
    [shared.document, sections, drafts, sentenceRecords, pastDrafting],
  );
  const hasOutline = useMemo(
    () =>
      deriveSkeletonOutlineExists({
        sharedDoc: shared.document,
        live,
        fallbackSections: sections,
      }),
    [shared.document, live, sections],
  );
  const currentSignature = useMemo(
    () => skeletonContentSignature(shared.document, workspaceSections),
    [shared.document, workspaceSections],
  );

  useEffect(() => {
    setLastSeenSignature(readLastSeenSignature(paperId));
  }, [paperId]);

  useEffect(() => {
    if (!open || !hasOutline || !currentSignature) return;
    setLastSeenSignature(currentSignature);
    writeLastSeenSignature(paperId, currentSignature);
  }, [open, hasOutline, currentSignature, paperId]);

  const controlState = useMemo(
    () =>
      resolveControlVisualState({
        hasOutline,
        isOpen: open,
        currentSignature,
        lastSeenSignature,
        lastUpdatedBy: shared.document.updatedBy ?? null,
      }),
    [hasOutline, open, currentSignature, lastSeenSignature, shared.document.updatedBy],
  );

  useEffect(() => {
    if (demoMode || typeof globalThis.location === "undefined") return;
    const key = new URLSearchParams(globalThis.location.search).get("skeletonSection")?.trim();
    if (key) show();
  }, [demoMode, show]);

  useEffect(() => {
    if (!open || demoMode || typeof globalThis.location === "undefined") return;
    const params = new URLSearchParams(globalThis.location.search);
    const key = params.get("skeletonSection")?.trim();
    if (!key) return;
    let matched: PaperSection | null = null;
    for (const row of sections) {
      if (row.sectionKey === key) {
        matched = row;
        break;
      }
    }
    if (!matched) return;
    setInitialSectionId(matched.id);
    params.delete("skeletonSection");
    const next = params.toString();
    globalThis.history.replaceState(
      null,
      "",
      `${globalThis.location.pathname}${next ? `?${next}` : ""}`,
    );
  }, [open, sections, demoMode]);

  const resolvedPaperTitle = shared.document.title?.trim() || paperTitle?.trim() || null;
  return (
    <>
      {desktopLayout.resolved ? (
        <FloatingSkeletonControl
          state={controlState}
          isOpen={open}
          isDesktop={isDesktopWorkspace}
          onOpen={show}
          buttonRef={tabRef}
        />
      ) : null}
      {open ? (
        <SkeletonWorkspacePanel
          mode={isDesktopWorkspace ? "desktop" : "phone"}
          paperId={paperId}
          paperTitle={resolvedPaperTitle}
          sharedDoc={shared.document}
          sections={workspaceSections}
          syncStatus={resolveSkeletonSyncStatus({
            saving: shared.saving,
            saveError: shared.saveError,
            pendingCount: shared.pendingOps.length,
          })}
          demoMode={demoMode}
          initialSectionId={initialSectionId}
          onClose={close}
          onStudentEdit={(nextDoc) => {
            const nextSig = skeletonContentSignature(nextDoc);
            setLastSeenSignature(nextSig);
            writeLastSeenSignature(paperId, nextSig);
          }}
          returnFocus={() =>
            opening.current
              ? null
              : returnFocus.current && document.contains(returnFocus.current)
                ? returnFocus.current
                : tabRef.current
          }
        />
      ) : null}
    </>
  );
}

const useLayoutEffectSafe = typeof document !== "undefined" ? useLayoutEffect : useEffect;

function readDesktopViewportMatch(): boolean {
  if (typeof globalThis.matchMedia === "function") {
    return globalThis.matchMedia("(min-width: 1024px)").matches;
  }
  if (typeof globalThis.innerWidth === "number") {
    return globalThis.innerWidth >= 1024;
  }
  return false;
}

function useDesktopLayoutState(override?: boolean): { isDesktop: boolean; resolved: boolean } {
  const [layout, setLayout] = useState<{ isDesktop: boolean; resolved: boolean }>(() =>
    override !== undefined
      ? { isDesktop: override, resolved: true }
      : { isDesktop: false, resolved: false },
  );

  useLayoutEffectSafe(() => {
    if (override !== undefined) {
      setLayout({ isDesktop: override, resolved: true });
      return;
    }
    const syncFromViewport = () => {
      const nextMatch = readDesktopViewportMatch();
      setLayout((prev) =>
        prev.resolved && prev.isDesktop === nextMatch
          ? prev
          : { isDesktop: nextMatch, resolved: true },
      );
    };
    syncFromViewport();
    const mq =
      typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia("(min-width: 1024px)")
        : null;
    const onMediaChange = (ev: MediaQueryListEvent) => {
      setLayout({ isDesktop: ev.matches, resolved: true });
    };
    if (mq) {
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onMediaChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onMediaChange);
      }
    }
    globalThis.addEventListener?.("resize", syncFromViewport);
    return () => {
      if (mq) {
        if (typeof mq.removeEventListener === "function") {
          mq.removeEventListener("change", onMediaChange);
        } else if (typeof mq.removeListener === "function") {
          mq.removeListener(onMediaChange);
        }
      }
      globalThis.removeEventListener?.("resize", syncFromViewport);
    };
  }, [override]);

  return override !== undefined ? { isDesktop: override, resolved: true } : layout;
}
