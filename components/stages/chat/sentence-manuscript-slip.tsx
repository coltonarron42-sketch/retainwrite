"use client";

const CHECK_ICON = (
  <svg className="inline-block shrink-0" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

/** Student sentence saved to the draft (main chat v3 slip). */
export function SentenceManuscriptSlip({ sectionTitle, sentence }: { sectionTitle: string; sentence: string }) {
  return (
    <div
      className="ml-auto max-w-[90%] rounded-[4px_14px_14px_4px] border border-ds-border border-l-[3px] border-l-ds-accent bg-white px-[13px] py-2 text-left"
      data-sentence-manuscript-slip
    >
      <p className="font-display text-[16px] leading-[1.52] text-ds-ink">{sentence}</p>
      <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-ds-accent">
        {CHECK_ICON}
        Added to {sectionTitle}
      </p>
    </div>
  );
}