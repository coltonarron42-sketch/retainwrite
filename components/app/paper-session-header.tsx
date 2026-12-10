"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { AppNavLink } from "@/components/app/app-nav-link";
import { LogOutButton } from "@/components/auth/log-out-button";

const sessionButton =
  "ds-focus whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] font-semibold text-ds-ink transition-colors duration-150 hover:text-ds-muted";

function paperSessionPath(pathname: string): boolean {
  return /^\/app\/papers\/[^/]+(\/|$)/.test(pathname);
}

export function PaperSessionHeader({
  nav,
}: {
  nav: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const inPaper = paperSessionPath(pathname);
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
        <Link href="/app" className="ds-focus inline-flex shrink-0 rounded-[8px]">
          <img
            src="/brand/RetainWrite-lockup-horizontal-light.svg"
            alt="RetainWrite"
            className="h-7 w-auto md:h-8"
          />
        </Link>
        <span className="h-12 w-12" aria-hidden />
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