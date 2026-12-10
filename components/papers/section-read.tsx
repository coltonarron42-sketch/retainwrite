"use client";

/**
 * Read-only look at one completed section. One text: the section as it
 * stands in the paper, the same words the skeleton line and the export use.
 */
export function SectionRead({
  title,
  text: sectionText,
  editHref,
  onEditSection,
  onBack,
  tone = "page",
}: {
  title: string;
  text: string;
  editHref?: string;
  onEditSection?: () => void;
  onBack: () => void;
  tone?: "page" | "ink";
}) {
  const ink = tone === "ink";
  const text = ink ? "text-ds-on-ink" : "text-ds-ink";
  const muted = ink ? "text-ds-on-ink-muted" : "text-ds-muted";
  const backClass = ink
    ? "skel-focus inline-flex min-h-[44px] items-center rounded-full px-3 text-[15px] font-semibold text-ds-on-ink hover:bg-white/10"
    : "ds-focus inline-flex min-h-[44px] items-center text-[16px] font-semibold text-ds-ink";
  return (
    <article data-section-read className="mx-auto w-full max-w-[640px] text-left">
      <button
        type="button"
        className={backClass}
        data-section-back
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }}
      >
        Back to the skeleton
      </button>
      <p className={`mt-6 text-[13px] font-semibold uppercase tracking-[0.08em] ${muted}`}>Read-only</p>
      <h2 className={`mt-2 font-display text-[28px] font-semibold leading-[1.2] ${text}`} data-skeleton-title>
        {title}
      </h2>
      {sectionText ? (
        <div className="mt-6 rounded-[10px] bg-ds-surface px-5 py-5 text-[16px] leading-[1.6] text-ds-ink" data-section-written>
          {sectionText.split("\n").filter((line) => line.trim()).map((line, index) => (
            <p key={`${index}-${line.slice(0, 24)}`} className={index ? "mt-3" : ""}>
              {line}
            </p>
          ))}
        </div>
      ) : (
        <p className={`mt-6 text-[16px] leading-[1.6] ${muted}`} data-section-unwritten>
          You haven&apos;t written this section yet.
        </p>
      )}
      {onEditSection ? (
        <button type="button" className="ds-btn-primary mt-8 inline-flex" data-edit-section onClick={onEditSection}>
          Edit this section
        </button>
      ) : editHref ? (
        <a href={editHref} className="ds-btn-primary mt-8 inline-flex" data-edit-section>
          Edit this section
        </a>
      ) : null}
    </article>
  );
}

export function editSectionHref(paperId: string, sectionKey: string): string {
  return `/app/papers/${paperId}/draft?section=${encodeURIComponent(sectionKey)}`;
}
