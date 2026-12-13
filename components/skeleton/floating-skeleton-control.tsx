"use client";

import { useEffect, useState, type RefObject } from "react";
import type { SkeletonControlState } from "@/lib/skeleton/floating-state";

type Props = {
  state: SkeletonControlState;
  isOpen: boolean;
  isDesktop: boolean;
  onOpen: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
};

const KEYBOARD_HIDE_RATIO = 0.6;

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isExternalTextEntryTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target.closest("[data-skeleton-panel]")) return false;
  const tag = target.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const inputType = (target.getAttribute("type") ?? "text").trim().toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if ((target as HTMLElement).isContentEditable === true) return true;
  const editableAttr = target.getAttribute("contenteditable");
  if (editableAttr !== null && editableAttr.toLowerCase() !== "false") return true;
  return Boolean(
    target.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'),
  );
}

function usePhoneInputFocusHidden(active: boolean): boolean {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!active || typeof document === "undefined") {
      setHidden(false);
      return;
    }
    setHidden(isExternalTextEntryTarget(document.activeElement));
    const handleFocusIn = (ev: FocusEvent) => {
      setHidden(isExternalTextEntryTarget(ev.target ?? document.activeElement));
    };
    const handleFocusOut = (ev: FocusEvent) => {
      if (ev.relatedTarget !== null) {
        setHidden(isExternalTextEntryTarget(ev.relatedTarget));
        return;
      }
      setHidden(false);
    };
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
    };
  }, [active]);

  return hidden;
}

function DocumentIcon({ className }: { className?: string }) {
  return (
    <svg
      width="16"
      height="18"
      viewBox="0 0 16 18"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M3 2.25h6.5L13 5.75v10a.75.75 0 0 1-.75.75H3.75A.75.75 0 0 1 3 15.75V2.25Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 2.25v3.5H13M5.5 9h5M5.5 12h3.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function usePhoneKeyboardMetrics(active: boolean): { lift: number; hidden: boolean } {
  const [metrics, setMetrics] = useState({ lift: 0, hidden: false });

  useEffect(() => {
    if (!active || typeof globalThis === "undefined") {
      setMetrics({ lift: 0, hidden: false });
      return;
    }
    const vv = globalThis.visualViewport;
    if (!vv) {
      setMetrics({ lift: 0, hidden: false });
      return;
    }
    const update = () => {
      const layoutH = globalThis.innerHeight || 0;
      const covered = layoutH - vv.height - vv.offsetTop;
      const lift = covered > 60 ? Math.round(covered) : 0;
      const hidden = layoutH > 0 && vv.height < layoutH * KEYBOARD_HIDE_RATIO;
      setMetrics({ lift, hidden });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    globalThis.addEventListener?.("resize", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      globalThis.removeEventListener?.("resize", update);
    };
  }, [active]);

  return metrics;
}

export function FloatingSkeletonControl({
  state,
  isOpen,
  isDesktop,
  onOpen,
  buttonRef,
}: Props) {
  const phoneKb = usePhoneKeyboardMetrics(!isDesktop && !isOpen);
  const phoneInputFocused = usePhoneInputFocusHidden(!isDesktop && !isOpen);

  if (isOpen) return null;
  if (!isDesktop && (phoneKb.hidden || phoneInputFocused)) return null;

  const isNeutral = state === "neutral";
  const hasNewDot = state === "new";

  const surfaceTone = isNeutral
    ? "border border-dashed border-[#9BA69B] bg-white text-[#566056] shadow-xs hover:bg-[#FAFBF8]"
    : "border border-[#0F2414] bg-[#0F2414] text-white shadow-md hover:bg-[#173620]";

  if (isDesktop) {
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpen}
        aria-expanded={isOpen}
        aria-label="Open The Skeleton"
        title="The Skeleton"
        data-skeleton-open
        data-skeleton-floating-control
        data-skeleton-control-variant="desktop-tab"
        data-skeleton-control-state={state}
        className={`ds-focus fixed right-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2 rounded-l-[12px] border-r-0 px-2.5 py-3.5 font-sans text-[12px] font-medium tracking-[0.04em] transition-colors duration-150 ${surfaceTone}`}
        style={{ marginRight: "env(safe-area-inset-right)" }}
      >
        {hasNewDot ? (
          <span
            data-skeleton-new-dot
            aria-hidden="true"
            className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full bg-[#FEC100] ring-2 ring-[#F5F5F1]"
          />
        ) : null}
        <DocumentIcon className="shrink-0" />
        <span className="[writing-mode:vertical-rl]">Skeleton</span>
      </button>
    );
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      aria-label="Open The Skeleton"
      title="The Skeleton"
      data-skeleton-open
      data-skeleton-floating-control
      data-skeleton-control-variant="phone-pill"
      data-skeleton-control-state={state}
      className={`ds-focus fixed z-30 inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors duration-150 ${surfaceTone}`}
      style={{
        bottom: `calc(var(--rw-dock-h, 88px) + ${phoneKb.lift}px + 12px)`,
        right: "max(12px, env(safe-area-inset-right))",
      }}
    >
      {hasNewDot ? (
        <span
          data-skeleton-new-dot
          aria-hidden="true"
          className="absolute -left-0.5 -top-0.5 h-3 w-3 rounded-full bg-[#FEC100] ring-2 ring-[#F5F5F1]"
        />
      ) : null}
      <DocumentIcon className="shrink-0" />
      <span className="sr-only">Skeleton</span>
    </button>
  );
}
