"use client";

const FLOW_CHECK_ICON = (
  <svg className="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** Chips above the composer dock (h06): 40px visual, 48px tap target. */
export function CoachingComposerChips({
  onShowExample,
  showFlowCheck,
  onFlowCheck,
}: {
  onShowExample: () => void;
  showFlowCheck: boolean;
  onFlowCheck: () => void;
}) {
  return (
    <div className="mb-2 flex flex-wrap gap-2 px-0.5" data-coaching-composer-chips>
      <button
        type="button"
        className="relative inline-flex h-10 min-h-[40px] items-center rounded-[18px] border border-ds-border bg-white px-3.5 text-[14px] font-semibold text-ds-ink before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-['']"
        data-chip-show-example
        onClick={onShowExample}
      >
        Show an example
      </button>
      {showFlowCheck ? (
        <button
          type="button"
          className="relative inline-flex h-10 min-h-[40px] items-center gap-1.5 rounded-[18px] border border-[#B9D3B6] bg-white px-3.5 text-[14px] font-semibold text-ds-accent before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-['']"
          data-chip-flow-check
          onClick={onFlowCheck}
        >
          {FLOW_CHECK_ICON}
          Flow check
        </button>
      ) : null}
    </div>
  );
}