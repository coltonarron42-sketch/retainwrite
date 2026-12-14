"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { AppNavLink } from "@/components/app/app-nav-link";
import { LogOutButton } from "@/components/auth/log-out-button";
import {
  applySharedDocumentOps,
  flushSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";

const sessionButton =
  "ds-focus whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] font-semibold text-ds-ink transition-colors duration-150 hover:text-ds-muted";

function paperIdFromPath(pathname: string): string | null {
  const match = /^\/app\/papers\/([^/]+)(?:\/|$)/.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

const isSavedPaperId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

function HeaderPaperTitle({ paperId }: { paperId: string }) {
  const shared = useSharedDocument(paperId);
  const displayTitle = shared.document.title?.trim() ?? "";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(displayTitle);
  const lastCommittedRef = useRef(displayTitle);

  useEffect(() => {
    if (!editing) {
      setDraft(displayTitle);
      lastCommittedRef.current = displayTitle;
    }
  }, [displayTitle, editing]);

  function commitTitle(rawValue: string, immediate: boolean) {
    const clean = rawValue.replace(/\s+/g, " ").trim();
    if (clean === lastCommittedRef.current) {
      if (immediate && !shared.demoMode) {
        void flushSharedDocument(paperId);
      }
      return;
    }
    lastCommittedRef.current = clean;
    applySharedDocumentOps(
      paperId,
      [{ type: "set_title", title: clean.length > 0 ? clean : null }],
      { actor: "student", demoMode: shared.demoMode, immediate },
    );
  }

  function handleChange(nextValue: string) {
    setDraft(nextValue);
    commitTitle(nextValue, false);
  }

  function finishEdit() {
    commitTitle(draft, true);
    setEditing(false);
  }

  function handleKeyDown(ev: ReactKeyboardEvent<HTMLInputElement>) {
    if (ev.key === "Enter" || ev.key === "Escape") {
      ev.preventDefault();
      finishEdit();
    }
  }

  if (editing) {
    return (
      <input
        type="text"
        autoFocus
        aria-label="Paper title"
        placeholder="New paper"
        data-header-title-input
        value={draft}
        onChange={(ev) => handleChange(ev.target.value)}
        onBlur={finishEdit}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[360px] rounded-[8px] border border-[#2E6B3E] bg-[#FAFCFA] px-2.5 py-1 text-center text-[15px] font-semibold text-ds-ink outline-none"
      />
    );
  }

  return (
    <button
      type="button"
      data-header-paper-title
      aria-label="Edit paper title"
      onClick={() => {
        setDraft(displayTitle);
        lastCommittedRef.current = displayTitle;
        setEditing(true);
      }}
      className="ds-focus inline-flex max-w-[360px] items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[15px] font-semibold text-ds-ink transition-colors hover:bg-[#F4F7F4]"
    >
      <span className={displayTitle ? "truncate text-ds-ink" : "truncate font-medium text-ds-muted"}>
        {displayTitle || "New paper"}
      </span>
    </button>
  );
}

export function PaperSessionHeader({
  nav,
}: {
  nav: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const paperId = paperIdFromPath(pathname);
  const inPaper = Boolean(paperId);
  const [open, setOpen] = useState(false);

  if (!inPaper) {
    return (
      <header className="border-b border-ds-border px-6 py-4 font-ds-sans md:px-16">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Link href="/" className="ds-focus inline-flex shrink-0 rounded-[8px]">
            <img
              src="/brand/RetainWrite-lockup-horizontal-light.svg"
              alt="RetainWrite"
              className="h-8 w-auto md:h-10"
            />
          </Link>
          <nav aria-label="Account" className="-mr-2 flex flex-wrap items-center gap-x-1 md:gap-x-3">
            {nav}
          </nav>
        </div>
      </header>
    );
  }

  return (
    <header className="border-b border-ds-border px-4 py-3 font-ds-sans md:px-8">
      <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3">
        <button
          type="button"
          className="inline-flex h-12 w-12 items-center justify-center rounded-full text-ds-ink"
          aria-label="Open menu"
          aria-expanded={open}
          data-paper-session-menu
          onClick={() => setOpen((v) => !v)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 9h16M4 15h11" />
          </svg>
        </button>
        <div className="flex min-w-0 flex-1 items-center justify-center px-2">
          {paperId && !isSavedPaperId(paperId) ? (
            // /app/papers/new is not a paper yet: plain title, and no request for a document (P3, 400 on new paper).
            <span data-header-paper-title className="inline-flex max-w-[360px] items-center px-2.5 py-1.5 text-[15px] font-medium text-ds-muted">
              New paper
            </span>
          ) : paperId ? (
            <HeaderPaperTitle paperId={paperId} />
          ) : null}
        </div>
        <Link href="/app" className="ds-focus inline-flex shrink-0 rounded-[8px]" aria-label="My papers">
          <img
            src="/brand/RetainWrite-lockup-horizontal-light.svg"
            alt="RetainWrite"
            className="h-6 w-auto md:h-7"
          />
        </Link>
      </div>
      {open ? (
        <nav
          className="mx-auto mt-2 flex max-w-[1100px] flex-col gap-1 rounded-[10px] border border-ds-border bg-white p-3 shadow-ds-card"
          aria-label="Account"
          data-paper-session-nav
        >
          {nav}
        </nav>
      ) : null}
    </header>
  );
}

export function AppHeaderNav({
  accessKind,
}: {
  accessKind: "user" | "demo" | "guest";
}) {
  return (
    <>
      <AppNavLink href="/app" exact>
        My papers
      </AppNavLink>
      <AppNavLink href="/app/billing">Billing</AppNavLink>
      <AppNavLink href="/pricing">Pricing</AppNavLink>
      {accessKind === "user" ? (
        <LogOutButton className={sessionButton} />
      ) : accessKind === "demo" ? (
        <LogOutButton className={sessionButton} label="Exit demo" />
      ) : null}
    </>
  );
}