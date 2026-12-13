"use client";

// PC-30 (Colton t197u): The Skeleton. A small tab on the right edge of every writing-stage page
// opens a full-screen, dark view of the whole paper in order. Done sections are white cards with
// the student's own saved words; the rest are just their titles. Hover (desktop) or press-and-hold
// (touch) lifts a section; click opens a read-only view. Edit this section starts drafting.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { SkeletonView } from "@/lib/skeleton/shape";
import { OPEN_EVENT, useLiveSkeleton } from "@/lib/skeleton/live";
import {
  paperSections,
  paperSectionsFromLoop,
  resolveSkeletonRows,
  skeletonWordsFromSession,
  type PaperSection,
  type SessionSectionLike,
  type SkeletonWords,
} from "@/lib/skeleton/sections";
import {
  SkeletonUndoToast,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";
import { ATTENTION_TAG as NEEDS_ATTENTION } from "@/lib/chat/loop-steps";
import {
  AttentionLabel,
  CheckBadge,
  DesktopSectionPane,
  IdeaBlock,
  LivingSectionBody,
  MarginRuleRail,
} from "@/components/skeleton/living-skeleton-views";
import {
  buildLivingSections,
  flowProgressRawFromAutosavePayload,
  isPaperPastDrafting,
  sentenceRecordsFromAutosavePayload,
  updatedSentenceRecordsForProse,
  type LivingSectionModel,
} from "@/lib/skeleton/living-model";
import {
  activeSectionIdOf,
  navCanStepBack,
  openAddNav,
  openCompareNav,
  openEditNav,
  openSectionNav,
  OVERVIEW_NAV,
  selectSentenceNav,
  stepBackNav,
  toggleSectionNav,
  type LivingSkeletonNav,
} from "@/lib/skeleton/living-nav";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import {
  buildSentenceUndoOps,
  draftsRecordFromSharedDocument,
  sentenceRecordsFromSharedDocument,
} from "@/lib/papers/shared-document";
import {
  applySharedDocumentOps,
  flushSharedDocument,
  refreshSharedDocument,
  seedSharedDocument,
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
import { publishSkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";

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
  /** "workspace" mounts the v3 Floating Skeleton; default "legacy" preserves SkeletonOverlay for locked tests (D1). */
  surface?: "workspace" | "legacy";
  /** Controlled open state when hosted inside PaperChatBridge's desktop split. */
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  paperTitle?: string | null;
  desktopOverride?: boolean;
};

type Fetched = { view: SkeletonView | null; building: boolean; words: SkeletonWords | null; sessionKeys: string[] | null; rows: PaperSection[] | null };

type UndoState = SkeletonUndoSnapshot & {
  priorRecords?: DraftSentenceRecord[];
};

const BUILDING = "Building your skeleton…";

export function SkeletonDock({
  paperId,
  paperStage,
  demoMode = false,
  titlePage = false,
  surface = "legacy",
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
  const isWorkspace = surface === "workspace";
  const desktopLayout = useDesktopLayoutState(desktopOverride);
  const isDesktopWorkspace = desktopLayout.isDesktop;
  const [lastSeenSignature, setLastSeenSignature] = useState(() => readLastSeenSignature(paperId));
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [initialSectionId, setInitialSectionId] = useState<string | null>(null);
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [fetchedDrafts, setFetchedDrafts] = useState<Record<string, string> | null>(null);
  const [fetchedRecords, setFetchedRecords] = useState<Record<string, DraftSentenceRecord[]> | null>(null);
  const [fetchedResumeScreen, setFetchedResumeScreen] = useState<string | null>(null);
  const [fetchedFlowProgress, setFetchedFlowProgress] = useState<string | null>(null);
  const tabRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const opening = useRef(false);

  const show = useCallback(() => {
    opening.current = false;
    setInitialSectionId(null);
    returnFocus.current = (document.activeElement as HTMLElement | null) ?? null;
    if (isWorkspace && !demoMode) {
      void refreshSharedDocument(paperId);
    }
    setOpen(true);
  }, [demoMode, isWorkspace, paperId, setOpen]);
  const close = useCallback(() => {
    void flushSharedDocument(paperId);
    setInitialSectionId(null);
    setOpen(false);
  }, [paperId, setOpen]);

  useEffect(() => {
    globalThis.addEventListener(OPEN_EVENT, show);
    return () => globalThis.removeEventListener(OPEN_EVENT, show);
  }, [show]);

  // Always the latest saved state: ask again every time it opens (autosave runs on its own so a slow or failed shape never blocks drafts).
  useEffect(() => {
    if (!open || demoMode) return;
    if (isWorkspace) {
      void refreshSharedDocument(paperId);
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const started = Date.now();
    const loadAutosave = async () => {
      try {
        const res = await fetch(`/api/papers/${paperId}/autosave`, { cache: "no-store" });
        const saved = (res.ok ? await res.json() : null) as {
          session?: { sections?: SessionSectionLike[]; outlineDone?: string[] };
          drafts?: { fieldKey: string; text: string }[];
          resume?: { screen?: string | null } | null;
          sentenceRecords?: Record<string, DraftSentenceRecord[]>;
        } | null;
        if (!alive || !saved) return;
        const sections = saved.session?.sections ?? null;
        const loadedDrafts = paperDraftsFromRows(saved.drafts ?? []);
        const loadedRecords = sentenceRecordsFromAutosavePayload(saved);
        setFetchedDrafts(loadedDrafts);
        setFetchedRecords(loadedRecords);
        setFetchedResumeScreen(saved.resume?.screen ?? null);
        setFetchedFlowProgress(flowProgressRawFromAutosavePayload(saved));
        if (sections?.length) {
          seedSharedDocument(paperId, {
            demoMode,
            sentenceRecords: loadedRecords,
            sections: sections.map((sec) => ({
              id: sec.key,
              title: sec.skeletonTitle || sec.title || sec.key,
              status: sec.status ?? "open",
              prose: loadedDrafts[sec.key] ?? "",
              notes: sec.lockedNotes?.length ? sec.lockedNotes : sec.ideas ?? [],
            })),
          });
        }
        setFetched((prev) => ({
          view: prev?.view ?? null,
          building: prev?.building ?? false,
          words: sections ? skeletonWordsFromSession(sections, saved.session?.outlineDone ?? []) : (prev?.words ?? null),
          sessionKeys: sections ? sections.map((s) => s.key) : (prev?.sessionKeys ?? null),
          rows: sections?.length ? paperSectionsFromLoop(sections) : (prev?.rows ?? null),
        }));
      } catch {
        /* keep current live copy */
      }
    };
    const loadSkeleton = async () => {
      try {
        const res = await fetch(`/api/papers/${paperId}/skeleton`, { cache: "no-store" });
        const skel = (res.ok ? await res.json() : null) as { view?: SkeletonView | null; building?: boolean; reason?: string } | null;
        if (!alive || !skel) return;
        const building = Boolean(skel.building) || skel.reason === "not_ready";
        setFetched((prev) => ({
          view: skel.view ?? null,
          building,
          words: prev?.words ?? null,
          sessionKeys: prev?.sessionKeys ?? null,
          rows: prev?.rows ?? null,
        }));
        if (building && skel.reason !== "not_ready" && Date.now() - started < 60_000) {
          timer = setTimeout(() => void loadSkeleton(), 2000);
        }
      } catch {
        /* keep current live copy */
      }
    };
    void loadAutosave();
    void loadSkeleton();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [open, paperId, demoMode, paperStage, isWorkspace]);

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
        ...(fetchedDrafts ?? {}),
        ...sharedDrafts,
      };
      for (const sec of shared.document.sections) {
        merged[sec.id] = sec.prose;
      }
      return merged;
    }
    return { ...sharedDrafts, ...(live?.drafts ?? {}), ...(fetchedDrafts ?? {}) };
  }, [fetchedDrafts, live?.drafts, shared.document.sections, shared.document.version, sharedDrafts]);
  const sentenceRecords = useMemo<Record<string, DraftSentenceRecord[]>>(() => {
    if (shared.document.version > 0) {
      const merged: Record<string, DraftSentenceRecord[]> = {
        ...(live?.sentenceRecords ?? {}),
        ...(fetchedRecords ?? {}),
        ...sharedRecords,
      };
      for (const sec of shared.document.sections) {
        merged[sec.id] = sharedRecords[sec.id] ?? [];
      }
      return merged;
    }
    return { ...sharedRecords, ...(live?.sentenceRecords ?? {}), ...(fetchedRecords ?? {}) };
  }, [
    fetchedRecords,
    live?.sentenceRecords,
    shared.document.sections,
    shared.document.version,
    sharedRecords,
  ]);
  const resumeScreen = fetchedResumeScreen ?? live?.resumeScreen ?? null;
  const flowProgressRaw = fetchedFlowProgress ?? live?.flowProgressRaw ?? null;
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

  // A fresh, finished shape from the server wins; otherwise what the chat shows.
  const view = fetched?.view && !fetched.building ? fetched.view : (live?.view ?? null);
  const liveWords = live?.words;
  const fetchedWords = fetched?.words;
  const words = useMemo<SkeletonWords>(() => (liveWords && Object.keys(liveWords).length ? liveWords : (fetchedWords ?? {})), [liveWords, fetchedWords]);
  const sessionKeys = live?.sessionKeys ?? fetched?.sessionKeys ?? null;
  const loopRows = live?.rows ?? fetched?.rows ?? null;
  const resolved = useMemo(
    () =>
      resolveSkeletonRows({
        loopRows,
        waiting: live?.waiting ?? null,
        paperStage,
        fallback: paperSections({ view, words, titlePage, sessionKeys }),
        fallbackWaiting: view ? null : (live?.waiting ?? (fetched?.building ? BUILDING : paperStage >= 2 ? BUILDING : "Share your assignment and I'll sketch your skeleton right away.")),
      }),
    [loopRows, live?.waiting, paperStage, view, words, titlePage, sessionKeys, fetched?.building],
  );
  const sections = resolved.sections;
  const waiting = resolved.waiting;

  const workspaceSections = useMemo(
    () =>
      isWorkspace
        ? buildWorkspaceSections({
            sharedDoc: shared.document,
            fallbackSections: sections,
            drafts,
            sentenceRecords,
            pastDrafting,
          })
        : [],
    [isWorkspace, shared.document, sections, drafts, sentenceRecords, pastDrafting],
  );
  const hasOutline = useMemo(
    () =>
      isWorkspace
        ? deriveSkeletonOutlineExists({
            sharedDoc: shared.document,
            live,
            fallbackSections: sections,
          })
        : false,
    [isWorkspace, shared.document, live, sections],
  );
  const currentSignature = useMemo(
    () => (isWorkspace ? skeletonContentSignature(shared.document, workspaceSections) : ""),
    [isWorkspace, shared.document, workspaceSections],
  );

  useEffect(() => {
    if (!isWorkspace) return;
    setLastSeenSignature(readLastSeenSignature(paperId));
  }, [isWorkspace, paperId]);

  useEffect(() => {
    if (!isWorkspace || !open || !hasOutline || !currentSignature) return;
    setLastSeenSignature(currentSignature);
    writeLastSeenSignature(paperId, currentSignature);
  }, [isWorkspace, open, hasOutline, currentSignature, paperId]);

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
    globalThis.history.replaceState(null, "", `${globalThis.location.pathname}${next ? `?${next}` : ""}`);
  }, [open, sections, demoMode]);

  async function undoLastHandSave() {
    if (!undo) return;
    const sharedSec = shared.document.sections.filter((s) => s.id === undo.sectionKey)[0];
    const currentSentences =
      sharedSec && (sharedSec.sentences.length > 0 || shared.document.version > 0)
        ? sharedSec.sentences
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((s) => s.text)
        : (sentenceRecords[undo.sectionKey]?.map((r) => r.text) ?? []);
    const priorSentences = undo.priorSentences ?? undo.priorRecords?.map((r) => r.text) ?? [];
    const ops = buildSentenceUndoOps({
      sectionId: undo.sectionKey,
      priorSentences,
      currentSentences,
    });
    if (ops.length > 0) {
      applySharedDocumentOps(paperId, ops, { immediate: true, demoMode });
    }
    setFetchedDrafts((prev) => ({ ...(prev ?? drafts), [undo.sectionKey]: undo.priorProse }));
    setFetchedRecords((prev) => {
      const base = prev ?? sentenceRecords;
      return {
        ...base,
        [undo.sectionKey]: undo.priorRecords ?? updatedSentenceRecordsForProse(base[undo.sectionKey], undo.priorProse),
      };
    });
    setUndo(null);
  }

  if (isWorkspace) {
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

  return (
    <>
      <button
        ref={tabRef}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Open The Skeleton: your whole paper, section by section"
        title="The Skeleton"
        data-skeleton-open
        data-skeleton-tab
        className="ds-focus fixed right-0 top-[38%] z-30 flex h-14 w-7 items-center justify-center rounded-l-[10px] border border-r-0 border-white/10 bg-ds-dark text-ds-on-dark-muted transition-[width,background-color] duration-150 hover:w-9 hover:bg-ds-dark md:h-16 md:w-9 md:hover:w-11"
        style={{ marginRight: "env(safe-area-inset-right)" }}
      >
        <SpineIcon />
      </button>
      {open ? (
        <SkeletonOverlay
          paperId={paperId}
          sections={sections}
          drafts={drafts}
          sentenceRecords={sentenceRecords}
          pastDrafting={pastDrafting}
          waiting={waiting}
          direction={view?.summary ?? null}
          interactive={(s) => Boolean(paperStage >= 2 && (s.sectionKey || s.completed || s.notes?.length))}
          canEdit={paperStage >= 2}
          initialSectionId={initialSectionId}
          undoToast={
            undo ? (
              <SkeletonUndoToast
                snapshot={undo}
                tone="dark"
                saveError={shared.saveError}
                onUndo={() => void undoLastHandSave()}
                onDismiss={() => setUndo(null)}
              />
            ) : null
          }
          onSaved={(snapshot, nextProse) => {
            const priorRecords = sentenceRecords[snapshot.sectionKey];
            setFetchedDrafts((prev) => ({ ...(prev ?? drafts), [snapshot.sectionKey]: nextProse }));
            setFetchedRecords((prev) => {
              const base = prev ?? sentenceRecords;
              return {
                ...base,
                [snapshot.sectionKey]: updatedSentenceRecordsForProse(
                  base[snapshot.sectionKey],
                  nextProse,
                ),
              };
            });
            setUndo((prev) =>
              prev && prev.sectionKey === snapshot.sectionKey
                ? prev
                : { ...snapshot, priorRecords },
            );
          }}
          onEditWithPau={({ sectionKey, sectionTitle, sectionProse, sentencePos, sentenceText, composerSeed }) => {
            publishSkeletonPauHandoff({
              paperId,
              sectionKey,
              sectionTitle,
              sentenceIndex: sentencePos,
              sentenceText,
              sectionProse,
              composerSeed,
            });
            close();
          }}
          onOpen={() => {}}
          onClose={close}
          returnFocus={() => (opening.current ? null : returnFocus.current && document.contains(returnFocus.current) ? returnFocus.current : tabRef.current)}
        />
      ) : null}
    </>
  );
}

function SpineIcon() {
  return (
    <svg width="14" height="22" viewBox="0 0 14 22" fill="none" aria-hidden="true">
      <rect x="3" y="1" width="8" height="3" rx="1.5" fill="currentColor" />
      <rect x="1" y="6.5" width="12" height="3" rx="1.5" fill="currentColor" />
      <rect x="1" y="12" width="12" height="3" rx="1.5" fill="currentColor" />
      <rect x="3" y="17.5" width="8" height="3" rx="1.5" fill="currentColor" />
    </svg>
  );
}

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** Keeps the page where it was: no scroll behind the overlay, same spot after (iOS too). */
function useScrollLock() {
  useEffect(() => {
    const y = window.scrollY;
    const body = document.body;
    const prev = { position: body.style.position, top: body.style.top, width: body.style.width, overflow: body.style.overflow };
    body.style.position = "fixed";
    body.style.top = `-${y}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      window.scrollTo({ top: y, left: 0, behavior: "instant" as ScrollBehavior });
    };
  }, []);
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

function useIsDesktopLayout(override?: boolean): boolean {
  return useDesktopLayoutState(override).isDesktop;
}

function safeNavForModel(next: LivingSkeletonNav, sentenceCount: number): LivingSkeletonNav {
  if ((next.screen === "selected" || next.screen === "compare") && next.sentencePos >= sentenceCount) {
    return { screen: "section", sectionId: next.sectionId };
  }
  return next;
}

export function SkeletonOverlay({
  paperId,
  sections,
  drafts,
  sentenceRecords,
  pastDrafting = false,
  waiting,
  interactive,
  canEdit = false,
  initialSectionId = null,
  desktopOverride,
  onOpen,
  onClose,
  onSaved,
  onEditWithPau,
  returnFocus,
  detail = null,
  undoToast = null,
  backLabel,
  onOverviewBack,
}: {
  paperId?: string;
  sections: PaperSection[];
  drafts?: Record<string, string>;
  sentenceRecords?: Record<string, DraftSentenceRecord[]>;
  pastDrafting?: boolean;
  waiting: string | null;
  direction: string | null;
  interactive: (s: PaperSection) => boolean;
  canEdit?: boolean;
  initialSectionId?: string | null;
  desktopOverride?: boolean;
  onOpen: (s: PaperSection) => void;
  onClose: () => void;
  onSaved?: (snapshot: SkeletonUndoSnapshot, nextProse: string) => void;
  onEditWithPau?: (payload: {
    sectionKey: string;
    sectionTitle: string;
    sectionProse: string;
    sentencePos: number;
    sentenceText: string;
    composerSeed: string;
  }) => void;
  returnFocus: () => HTMLElement | null;
  detail?: ReactNode;
  undoToast?: ReactNode;
  backLabel?: string;
  onOverviewBack?: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [nav, setNav] = useState<LivingSkeletonNav>(() =>
    initialSectionId ? openSectionNav(initialSectionId) : OVERVIEW_NAV,
  );
  const isDesktop = useIsDesktopLayout(desktopOverride);
  const navRef = useRef<LivingSkeletonNav>(nav);
  const onCloseRef = useRef(onClose);
  const onOverviewBackRef = useRef(onOverviewBack);
  const detailActiveRef = useRef(Boolean(detail));
  useEffect(() => {
    navRef.current = nav;
    onCloseRef.current = onClose;
    onOverviewBackRef.current = onOverviewBack;
    detailActiveRef.current = Boolean(detail);
  }, [nav, onClose, onOverviewBack, detail]);
  const [shown, setShown] = useState(false);
  const [activeSectionKey, setActiveSectionKey] = useState<string | null>(null);
  const appliedInitialRef = useRef<string | null>(initialSectionId);
  useScrollLock();

  useEffect(() => {
    if (initialSectionId && appliedInitialRef.current !== initialSectionId) {
      appliedInitialRef.current = initialSectionId;
      setNav(openSectionNav(initialSectionId));
    }
  }, [initialSectionId]);

  const models = useMemo(
    () => buildLivingSections({ sections, drafts, sentenceRecords, pastDrafting }),
    [sections, drafts, sentenceRecords, pastDrafting],
  );

  const activeSectionId = activeSectionIdOf(nav);
  const activeModel = useMemo<LivingSectionModel | null>(() => {
    if (!activeSectionId) return null;
    for (const m of models) {
      if (m.section.id === activeSectionId) return m;
    }
    for (const m of models) {
      if (m.sectionKey === activeSectionId || (activeSectionKey && m.sectionKey === activeSectionKey)) {
        return m;
      }
    }
    return null;
  }, [models, activeSectionId, activeSectionKey]);
  const resolvedActiveSectionId = activeModel?.section.id ?? activeSectionId;
  const resolvedNav: LivingSkeletonNav =
    activeModel && nav.screen !== "overview" && nav.sectionId !== activeModel.section.id
      ? { ...nav, sectionId: activeModel.section.id }
      : nav;
  const activeSentenceCountRef = useRef(activeModel?.sentences.length ?? 0);
  useEffect(() => {
    activeSentenceCountRef.current = activeModel?.sentences.length ?? 0;
  }, [activeModel]);
  useEffect(() => {
    if (activeModel && nav.screen !== "overview" && activeSectionId !== activeModel.section.id) {
      setNav((prev) =>
        prev.screen === "overview" ? prev : { ...prev, sectionId: activeModel.section.id },
      );
    }
  }, [activeModel, nav.screen, activeSectionId]);

  const handleHeaderBack = useCallback(() => {
    if (detailActiveRef.current && onOverviewBackRef.current) {
      onOverviewBackRef.current();
      return;
    }
    const prev = stepBackNav(navRef.current);
    if (prev) {
      setNav(safeNavForModel(prev, activeSentenceCountRef.current));
      return;
    }
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const undoInert = inertBehind(dialogRef.current);
    closeRef.current?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(() => setShown(true));
    const back = returnFocus;
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      handleHeaderBack();
    };
    document.addEventListener("keydown", onDocKey, true);
    return () => {
      document.removeEventListener("keydown", onDocKey, true);
      undoInert();
      cancelAnimationFrame(raf);
      const el = back();
      globalThis.setTimeout(() => el?.focus({ preventScroll: true }), 0);
    };
    // once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const root = dialogRef.current;
    if (!root) return;
    if (e.key === "Tab") {
      const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    const activeTag = document.activeElement?.tagName ?? "";
    if (activeTag === "TEXTAREA" || activeTag === "INPUT") return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      const items = [...root.querySelectorAll<HTMLElement>("[data-skeleton-item]")];
      if (!items.length) return;
      let at = -1;
      for (let pos = 0; pos < items.length; pos += 1) {
        if (items[pos] === document.activeElement) {
          at = pos;
          break;
        }
      }
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? items.length - 1
            : e.key === "ArrowDown"
              ? Math.min(items.length - 1, at + 1)
              : Math.max(0, at < 0 ? 0 : at - 1);
      e.preventDefault();
      items[next]?.focus();
      items[next]?.scrollIntoView?.({ block: "nearest" });
    }
  };

  const handleToggleSection = (model: LivingSectionModel) => {
    if (!model.canExpand || !interactive(model.section)) return;
    setActiveSectionKey(model.sectionKey);
    setNav((prev) => toggleSectionNav(prev, model.section.id, model.canExpand));
    onOpen(model.section);
  };

  const handleSaved = (snapshot: SkeletonUndoSnapshot, nextProse: string) => {
    onSaved?.(snapshot, nextProse);
  };

  const resolvedBackLabel =
    backLabel ??
    (navCanStepBack(nav) ? "Back" : isDesktop ? "Back to your work" : "Back");

  const renderSectionBody = (model: LivingSectionModel) => (
    <LivingSectionBody
      paperId={paperId}
      model={model}
      nav={resolvedNav}
      canEdit={canEdit && Boolean(paperId && onSaved)}
      onSelectSentence={(sentencePos) => setNav(selectSentenceNav(model.section.id, sentencePos))}
      onViewIdeas={() => setNav((prev) => openCompareNav(prev))}
      onEditSentence={() => setNav((prev) => openEditNav(prev))}
      onAddAt={(insertAt) => setNav(openAddNav(model.section.id, insertAt))}
      onBackFromEdit={() =>
        setNav((prev) => {
          const next = stepBackNav(prev) ?? { screen: "section", sectionId: model.section.id };
          return safeNavForModel(next, model.sentences.length);
        })
      }
      onSaved={handleSaved}
      onEditWithPau={onEditWithPau}
    />
  );

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="skeleton-title"
      data-skeleton-panel
      data-skeleton-overlay
      data-skeleton-screen={nav.screen}
      onKeyDown={onKeyDown}
      className={`skel-overlay fixed inset-0 z-[70] flex flex-col bg-[#0F2414] text-[#F1F5F1] ${shown ? "skel-overlay-in" : ""}`}
      style={{
        height: "100dvh",
        paddingTop: "env(safe-area-inset-top)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
      <header className="flex min-h-[56px] shrink-0 items-center justify-between gap-3 border-b border-[rgba(181,201,184,0.18)] px-4 lg:min-h-[64px] lg:px-8">
        <button
          ref={closeRef}
          type="button"
          onClick={handleHeaderBack}
          className="skel-focus inline-flex min-h-[48px] items-center gap-2 rounded-[4px] px-2 font-sans text-[15px] font-medium text-[#B5C9B8] hover:text-white"
          data-skeleton-close
          data-skeleton-back
        >
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M12.5 4.5 7 10l5.5 5.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>{resolvedBackLabel}</span>
        </button>
        <h2
          id="skeleton-title"
          className="whitespace-nowrap font-display text-[13px] font-semibold uppercase tracking-[0.16em] text-[#F1F5F1]"
        >
          The Skeleton
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close The Skeleton"
          className="skel-focus inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-[4px] px-2 font-sans text-[15px] font-medium text-[#B5C9B8] hover:text-white"
          data-skeleton-dismiss
        >
          {isDesktop ? <span>Close The Skeleton</span> : null}
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        style={{ paddingBottom: "max(40px, env(safe-area-inset-bottom))" }}
      >
        {detail ? (
          <div className="mx-auto w-full max-w-[600px] px-5 pb-10 pt-6">{detail}</div>
        ) : !models.length ? (
          <div className="mx-auto w-full max-w-[600px] px-5 pb-10 pt-6">
            <p className="mt-[20vh] text-center font-sans text-[16px] text-[#B5C9B8]" role="status" data-skeleton-waiting>
              <span className="skel-pulse">{waiting ?? BUILDING}</span>
            </p>
          </div>
        ) : isDesktop ? (
          <div
            className="mx-auto grid w-full max-w-[1280px] grid-cols-[minmax(320px,440px)_minmax(0,1fr)] items-start gap-12 px-8 pb-12 pt-8"
            data-skeleton-desktop-layout
          >
            <div>
              <LivingSectionList
                models={models}
                activeSectionId={resolvedActiveSectionId}
                interactive={interactive}
                inlineExpand={false}
                onToggle={handleToggleSection}
                renderBody={renderSectionBody}
              />
              {undoToast}
            </div>
            <div className="min-w-0 pt-2">
              {activeModel ? (
                <DesktopSectionPane model={activeModel}>
                  {renderSectionBody(activeModel)}
                </DesktopSectionPane>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mx-auto w-full max-w-[540px] px-5 pb-12 pt-4">
            <LivingSectionList
              models={models}
              activeSectionId={resolvedActiveSectionId}
              interactive={interactive}
              inlineExpand
              onToggle={handleToggleSection}
              renderBody={renderSectionBody}
            />
            {undoToast}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Makes everything in <body> except the dialog inert (and hidden from screen readers), and
 * returns how to undo it. Elements that were already inert stay that way. Vercel's preview
 * toolbar is left alone (it's not part of the app).
 */
export function inertBehind(dialog: HTMLElement | null): () => void {
  if (!dialog || typeof document === "undefined") return () => {};
  const changed: HTMLElement[] = [];
  for (const el of Array.from(document.body.children)) {
    if (!(el instanceof HTMLElement) || el === dialog || el.contains(dialog)) continue;
    if (el.inert || /^(script|style|vercel-live-feedback)$/i.test(el.tagName)) continue;
    el.inert = true;
    el.setAttribute("data-skeleton-inert", "");
    changed.push(el);
  }
  return () => {
    for (const el of changed) {
      el.inert = false;
      el.removeAttribute("data-skeleton-inert");
    }
  };
}

function LivingSectionList({
  models,
  activeSectionId,
  interactive,
  inlineExpand,
  onToggle,
  renderBody,
}: {
  models: LivingSectionModel[];
  activeSectionId: string | null;
  interactive: (s: PaperSection) => boolean;
  inlineExpand: boolean;
  onToggle: (model: LivingSectionModel) => void;
  renderBody: (model: LivingSectionModel) => ReactNode;
}) {
  return (
    <ol className="flex flex-col items-stretch" aria-label="Your paper, in order">
      {models.map((model) => {
        const prevModel = model.pos > 0 ? models[model.pos - 1]! : null;
        const section = model.section;
        const isOpen = activeSectionId === section.id;
        const canOpen = model.canExpand && interactive(section);
        const showCollapsedIdeas =
          model.progress === "ideas_only" && (!inlineExpand || !isOpen);

        const titleRow = (
          <span className="flex w-full items-start justify-between gap-3 text-left">
            <span
              className={`font-display text-[17px] leading-[1.35] ${
                isOpen ? "font-semibold text-white" : "font-medium text-[#F1F5F1]"
              }`}
              data-skeleton-title
            >
              {section.title}
              {model.progress === "drafted" ? null : (
                <span className="sr-only">
                  {model.progress === "empty" ? ` (${NEEDS_ATTENTION})` : " (in progress)"}
                </span>
              )}
            </span>
            {model.progress === "drafted" ? <CheckBadge /> : null}
          </span>
        );

        return (
          <li
            key={section.id}
            className="relative pb-3 pl-[22px] pt-4"
            data-skeleton-row={section.id}
            data-skeleton-progress={model.progress}
            data-completed={model.progress === "drafted" ? "" : undefined}
          >
            <MarginRuleRail model={model} prevModel={prevModel} />
            {canOpen ? (
              <button
                type="button"
                data-skeleton-item
                data-skeleton-block={section.id}
                aria-expanded={isOpen}
                className="skel-focus block w-full cursor-pointer rounded-[4px] py-0.5 text-left"
                onClick={() => onToggle(model)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    if (!e.repeat) onToggle(model);
                  }
                }}
              >
                {titleRow}
              </button>
            ) : (
              <div
                className="py-0.5 text-left"
                data-skeleton-empty={model.progress === "empty" ? section.id : undefined}
              >
                {titleRow}
                {model.progress === "empty" ? <AttentionLabel label={NEEDS_ATTENTION} /> : null}
              </div>
            )}
            {showCollapsedIdeas ? (
              <IdeaBlock ideas={model.ideas} className="mt-2.5" />
            ) : null}
            {inlineExpand && isOpen ? renderBody(model) : null}
          </li>
        );
      })}
    </ol>
  );
}
