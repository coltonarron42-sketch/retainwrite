"use client";

// PC-30 (Colton t197u): The Skeleton. A small tab on the right edge of every writing-stage page
// opens a full-screen, dark view of the whole paper in order. Done sections are white cards with
// the student's own saved words; the rest are just their titles. Hover (desktop) or press-and-hold
// (touch) lifts a section; click opens a read-only view. Edit this section starts drafting.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { SkeletonView } from "@/lib/skeleton/shape";
import { HOLD_MS, IDLE, pressReduce, type PressEvent, type PressState } from "@/lib/skeleton/long-press";
import { OPEN_EVENT, useLiveSkeleton } from "@/lib/skeleton/live";
import { paperSections, paperSectionsFromLoop, previewText, resolveSkeletonRows, skeletonWordsFromSession, type PaperSection, type SessionSectionLike, type SkeletonWords } from "@/lib/skeleton/sections";
import { NEEDS_ATTENTION } from "@/lib/coaching/researchCopy";
import {
  SkeletonHandEditPane,
  SkeletonSectionRead,
  SkeletonUndoToast,
  type SkeletonHandMode,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";
import { sectionContentKey } from "@/lib/papers/draft-box";
import { persistField } from "@/lib/papers/persist";
import { publishSkeletonPauHandoff } from "@/lib/skeleton/pau-handoff";
import { paperDraftsFromRows } from "@/lib/papers/draft-box";
import { sectionDisplayText, sectionSavedBlank } from "@/lib/papers/student-paper";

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
};

type Fetched = { view: SkeletonView | null; building: boolean; words: SkeletonWords | null; sessionKeys: string[] | null; rows: PaperSection[] | null };

const BUILDING = "Building your skeleton…";

export function SkeletonDock({ paperId, paperStage, demoMode = false, titlePage = false }: Props) {
  const live = useLiveSkeleton(paperId);
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState<Fetched | null>(null);
  const [reading, setReading] = useState<PaperSection | null>(null);
  const [handMode, setHandMode] = useState<SkeletonHandMode | null>(null);
  const [undo, setUndo] = useState<SkeletonUndoSnapshot | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const tabRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  // Opening a section moves focus into the chat (its box); closing otherwise goes back to the tab.
  const opening = useRef(false);

  const show = useCallback(() => {
    opening.current = false;
    setReading(null);
    setHandMode(null);
    returnFocus.current = (document.activeElement as HTMLElement | null) ?? null;
    setOpen(true);
  }, []);
  const close = useCallback(() => {
    setReading(null);
    setHandMode(null);
    setOpen(false);
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, [show]);

  // Always the latest saved state: ask again every time it opens (and while the shape is being built).
  useEffect(() => {
    if (!open || demoMode) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const started = Date.now();
    const load = async () => {
      try {
        const [skel, saved] = await Promise.all([
          fetch(`/api/papers/${paperId}/skeleton`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)) as Promise<{ view?: SkeletonView | null; building?: boolean; reason?: string } | null>,
          paperStage >= 2
            ? (fetch(`/api/papers/${paperId}/autosave`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)) as Promise<{ session?: { sections?: SessionSectionLike[]; outlineDone?: string[] }; drafts?: { fieldKey: string; text: string }[] } | null>)
            : Promise.resolve(null),
        ]);
        if (!alive) return;
        const sections = saved?.session?.sections ?? null;
        setDrafts(paperDraftsFromRows(saved?.drafts ?? []));
        const building = Boolean(skel?.building) || skel?.reason === "not_ready";
        setFetched({
          view: skel?.view ?? null,
          building,
          words: sections ? skeletonWordsFromSession(sections, saved?.session?.outlineDone ?? []) : null,
          sessionKeys: sections ? sections.map((s) => s.key) : null,
          rows: sections?.length ? paperSectionsFromLoop(sections) : null,
        });
        // The real shape is on its way: keep asking (like the chat does), for up to a minute.
        if (building && skel?.reason !== "not_ready" && Date.now() - started < 60_000) timer = setTimeout(() => void load(), 2000);
      } catch {
        /* the chat's copy still shows */
      }
    };
    void load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
    // Refetch per open, not per keystroke in the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, paperId, demoMode, paperStage]);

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

  useEffect(() => {
    if (demoMode || typeof window === "undefined") return;
    const key = new URLSearchParams(window.location.search).get("skeletonSection")?.trim();
    if (key) show();
  }, [demoMode, show]);

  useEffect(() => {
    if (!open || demoMode || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const key = params.get("skeletonSection")?.trim();
    if (!key) return;
    const match = sections.find((s) => s.sectionKey === key && s.completed);
    if (!match) return;
    setHandMode(null);
    setReading(match);
    params.delete("skeletonSection");
    const next = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
  }, [open, sections, demoMode]);

  const openSection = (s: PaperSection) => {
    if (!s.completed || !s.sectionKey || paperStage < 2) return;
    setHandMode(null);
    setReading(s);
  };

  const readingProse = reading?.sectionKey
    ? sectionDisplayText(drafts, reading.sectionKey, reading.notes ?? [])
    : "";

  async function undoLastHandSave() {
    if (!undo) return;
    const ok = await persistField(paperId, {
      fieldKey: sectionContentKey(undo.sectionKey),
      text: undo.priorProse,
      submitted: true,
    });
    if (!ok) return;
    setDrafts((prev) => ({ ...prev, [undo.sectionKey]: undo.priorProse }));
    setUndo(null);
  }

  const detail =
    reading && reading.sectionKey && handMode ? (
      <SkeletonHandEditPane
        paperId={paperId}
        sectionTitle={reading.title}
        sectionKey={reading.sectionKey}
        prose={readingProse}
        mode={handMode}
        onBack={() => setHandMode(null)}
        onEditWithPau={({ sentenceIndex, sentenceText, composerSeed }) => {
          const sectionKey = reading.sectionKey;
          if (!sectionKey) return;
          publishSkeletonPauHandoff({
            paperId,
            sectionKey,
            sectionTitle: reading.title,
            sentenceIndex,
            sentenceText,
            sectionProse: readingProse,
            composerSeed,
          });
          setHandMode(null);
          setReading(null);
          close();
        }}
        onSaved={(snapshot, nextProse) => {
          setDrafts((prev) => ({ ...prev, [snapshot.sectionKey]: nextProse }));
          setUndo(snapshot);
          setHandMode(null);
          setReading(null);
        }}
      />
    ) : reading && reading.sectionKey ? (
      <SkeletonSectionRead
        sectionTitle={reading.title}
        sectionKey={reading.sectionKey}
        prose={readingProse}
        onBack={() => setReading(null)}
        onEditSentence={(sentenceIndex) => setHandMode({ kind: "edit", sentenceIndex })}
        onAddAt={(insertAt) => setHandMode({ kind: "add", insertAt })}
      />
    ) : null;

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
          sections={sections}
          drafts={drafts}
          waiting={waiting}
          direction={view?.summary ?? null}
          interactive={(s) => Boolean(s.completed && s.sectionKey && paperStage >= 2)}
          detail={detail}
          undoToast={
            undo ? <SkeletonUndoToast snapshot={undo} onUndo={() => void undoLastHandSave()} onDismiss={() => setUndo(null)} /> : null
          }
          handSkin
          backLabel={reading ? (handMode ? reading.title : "Skeleton") : paperStage >= 2 ? "Back to chat" : "Back"}
          onOverviewBack={reading ? () => (handMode ? setHandMode(null) : setReading(null)) : undefined}
          onOpen={openSection}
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

export function SkeletonOverlay({
  sections,
  drafts = {},
  waiting,
  direction,
  interactive,
  onOpen,
  onClose,
  returnFocus,
  detail = null,
  undoToast = null,
  handSkin = false,
  backLabel,
  onOverviewBack,
}: {
  sections: PaperSection[];
  drafts?: Record<string, string>;
  waiting: string | null;
  direction: string | null;
  interactive: (s: PaperSection) => boolean;
  onOpen: (s: PaperSection) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
  detail?: ReactNode;
  undoToast?: ReactNode;
  handSkin?: boolean;
  backLabel?: string;
  onOverviewBack?: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const onOverviewBackRef = useRef(onOverviewBack);
  const detailActiveRef = useRef(Boolean(detail));
  onCloseRef.current = onClose;
  onOverviewBackRef.current = onOverviewBack;
  detailActiveRef.current = Boolean(detail);
  const [shown, setShown] = useState(false);
  useScrollLock();

  useEffect(() => {
    // QA #2: the page behind is out of reach (screen readers, Tab, clicks) while this is open.
    const undo = inertBehind(dialogRef.current);
    closeRef.current?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(() => setShown(true));
    const back = returnFocus;
    // Escape must close no matter where focus is: clicking a non-interactive title
    // (live Stage 1) can blur the dialog so a div onKeyDown never sees the key.
    const onDocKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (detailActiveRef.current && onOverviewBackRef.current) onOverviewBackRef.current();
      else onCloseRef.current();
    };
    document.addEventListener("keydown", onDocKey, true);
    return () => {
      document.removeEventListener("keydown", onDocKey, true);
      undo();
      cancelAnimationFrame(raf);
      // Focus goes back where it was (the tab) when it closes.
      const el = back();
      window.setTimeout(() => el?.focus({ preventScroll: true }), 0);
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
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      const items = [...root.querySelectorAll<HTMLElement>("[data-skeleton-item]")];
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? Math.min(items.length - 1, at + 1) : Math.max(0, at < 0 ? 0 : at - 1);
      e.preventDefault();
      items[next]?.focus();
      items[next]?.scrollIntoView({ block: "nearest" });
    }
  };

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="skeleton-title"
      data-skeleton-panel
      data-skeleton-overlay
      onKeyDown={onKeyDown}
      className={`skel-overlay fixed inset-0 z-[70] flex flex-col ${handSkin ? "bg-ds-page text-ds-ink md:left-auto md:w-[min(520px,48vw)] md:border-l md:border-ds-border md:shadow-ds-card" : "bg-ds-dark text-ds-on-dark"} ${shown ? "skel-overlay-in" : ""}`}
      style={{ height: "100dvh", paddingTop: "env(safe-area-inset-top)", paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}
      data-skeleton-hand-skin={handSkin ? "" : undefined}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 md:px-8 md:py-5">
        <button
          ref={closeRef}
          type="button"
          onClick={() => (onOverviewBack && detail ? onOverviewBack() : onClose())}
          className={`skel-focus skel-hand-focus inline-flex min-h-[44px] items-center gap-2 rounded-full px-3 text-[15px] font-semibold ${handSkin ? "text-ds-ink hover:bg-ds-sage-wash/50" : "text-ds-on-ink hover:bg-white/10"}`}
          data-skeleton-close
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M12.5 4.5 7 10l5.5 5.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{backLabel ?? (handSkin ? "Back to chat" : "Back")}</span>
        </button>
        <h2 id="skeleton-title" className={`whitespace-nowrap font-display text-[13px] font-semibold uppercase tracking-[0.08em] md:text-[15px] ${handSkin ? "text-ds-muted" : "text-ds-on-ink-muted"}`}>
          The Skeleton
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close The Skeleton"
          className={`skel-focus skel-hand-focus inline-flex h-11 w-11 items-center justify-center rounded-full ${handSkin ? "text-ds-ink hover:bg-ds-sage-wash/50" : "text-ds-on-ink hover:bg-white/10"}`}
        >
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: "max(40px, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto w-full max-w-[600px] px-5 pb-10 pt-4 md:pt-8">
          {direction && !detail ? (
            <p className={`mx-auto mb-10 max-w-[480px] text-center text-[14px] leading-[1.6] ${handSkin ? "text-ds-muted" : "text-ds-on-ink-muted"}`} data-skeleton-direction>
              {direction}
            </p>
          ) : null}
          {detail ? (
            detail
          ) : !sections.length ? (
            <p className={`mt-[20vh] text-center text-[16px] ${handSkin ? "text-ds-muted" : "text-ds-on-ink-muted"}`} role="status" data-skeleton-waiting>
              <span className="skel-pulse">{waiting ?? BUILDING}</span>
            </p>
          ) : (
            <>
              <SectionList sections={sections} drafts={drafts} interactive={interactive} onOpen={onOpen} handSkin={handSkin} />
              {undoToast}
            </>
          )}
        </div>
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

function SectionList({
  sections,
  drafts,
  interactive,
  onOpen,
  handSkin = false,
}: {
  sections: PaperSection[];
  drafts: Record<string, string>;
  interactive: (s: PaperSection) => boolean;
  onOpen: (s: PaperSection) => void;
  handSkin?: boolean;
}) {
  const [press, setPress] = useState<PressState>(IDLE);
  const pressRef = useRef<PressState>(IDLE);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTouchUp = useRef(0);
  const byId = useMemo(() => new Map(sections.map((s) => [s.id, s])), [sections]);

  const dispatch = (ev: PressEvent) => {
    const r = pressReduce(pressRef.current, ev);
    pressRef.current = r.state;
    setPress(r.state);
    if (r.state.phase !== "pressing" && timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (r.open) {
      const s = byId.get(r.open);
      if (s) onOpen(s);
    }
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const touchy = (e: ReactPointerEvent) => e.pointerType === "touch" || e.pointerType === "pen";

  return (
    <ol className="flex flex-col items-stretch gap-9" aria-label="Your paper, in order">
      {sections.map((s) => {
        // Pattern 2: only completed rows are clickable; unfinished show "needs attention".
        const emptied = s.completed && sectionSavedBlank(drafts, s.sectionKey ?? s.id);
        const done = s.completed && !emptied;
        const can = interactive(s) && s.completed;
        const lifted = press.phase === "lifted" && press.id === s.id;
        const summary = done ? sectionDisplayText(drafts, s.sectionKey ?? s.id, s.notes ?? []) || s.decisionSummary || previewText(s.preview) : "";
        const content = (
          <>
            {s.kicker ? (
              <span className="mb-1 block text-center text-[11px] font-medium uppercase tracking-[0.14em] text-ds-on-ink-muted" data-skeleton-kicker>
                {s.kicker}
                <span className="sr-only">: </span>
              </span>
            ) : null}
            <span className={`block text-center font-display text-[15px] font-medium tracking-[0.02em] md:text-[16px] ${handSkin ? "text-ds-ink" : "text-ds-on-ink"}`} data-skeleton-title>
              {s.title}
              {done ? null : <span className="sr-only"> (not started yet)</span>}
            </span>
            {done ? (
              <span className="skel-card skel-card-done mt-3 block rounded-[4px] bg-white px-5 py-4 text-left text-[15px] leading-[1.65] text-ds-ink md:px-6 md:py-5" data-skeleton-words={s.id}>
                <span className="mb-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-ds-sage-wash text-ds-sage-ink" aria-hidden="true" data-skeleton-check>
                  <svg width="14" height="14" viewBox="0 0 20 20" fill="none"><path d="m5 10.5 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                <span className="skel-summary-clamp block">{summary}</span>
              </span>
            ) : (
              <span className="mt-2 inline-flex items-center justify-center gap-1.5 text-center text-[13px] font-medium text-ds-attention-on-ink" data-skeleton-attention>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M6 3.4v2.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <circle cx="6" cy="8.5" r="0.7" fill="currentColor" />
                </svg>
                {NEEDS_ATTENTION}
              </span>
            )}
          </>
        );
        return (
          <li key={s.id} data-skeleton-row={s.id} data-completed={s.completed ? "" : undefined}>
            {can ? (
              <button
                type="button"
                data-skeleton-item
                data-skeleton-block={s.id}
                data-locked={s.completed ? "" : undefined}
                data-lifted={lifted ? "" : undefined}
                className={`skel-item skel-focus block w-full cursor-pointer rounded-[6px] p-1 ${s.completed ? "skel-item-card" : "skel-item-title"}`}
                onClick={() => onOpen(s)}
                onPointerDown={(e) => {
                  if (!touchy(e)) return;
                  dispatch({ type: "down", id: s.id, x: e.clientX, y: e.clientY, t: performance.now() });
                  timer.current = setTimeout(() => dispatch({ type: "tick", t: performance.now() }), HOLD_MS);
                }}
                onPointerMove={(e) => {
                  if (touchy(e)) dispatch({ type: "move", x: e.clientX, y: e.clientY });
                }}
                onPointerUp={(e) => {
                  if (!touchy(e)) return;
                  lastTouchUp.current = Date.now();
                  dispatch({ type: "up", t: performance.now() });
                }}
                onPointerCancel={() => dispatch({ type: "cancel" })}
                onPointerLeave={(e) => {
                  if (touchy(e)) dispatch({ type: "cancel" });
                }}
                onKeyDown={(e) => {
                  // QA #6: Space opens a focused section exactly like Enter (once, on key down).
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    if (!e.repeat) onOpen(s);
                  }
                }}
                onContextMenu={(e) => e.preventDefault()}
              >
                {content}
              </button>
            ) : (
              <div className="p-1" data-skeleton-empty={s.completed ? undefined : s.id}>
                {content}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
