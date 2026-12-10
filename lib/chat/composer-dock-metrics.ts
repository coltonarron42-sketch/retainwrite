/** Shared with ComposerDock (ResizeObserver on the fixed dock shell incl. chips + composer). */
export const COMPOSER_DOCK_HEIGHT_VAR = "--rw-dock-h";

/** Used when the dock has not measured yet (avoid writing `0px`, which breaks Tailwind `max()`). */
export const COMPOSER_DOCK_HEIGHT_FALLBACK = "7rem";

/** Scroll/pad clearance for content above the fixed dock at any viewport width. */
export function composerDockClearanceStyle(): { scrollMarginBottom: string } {
  return {
    scrollMarginBottom: `var(${COMPOSER_DOCK_HEIGHT_VAR}, ${COMPOSER_DOCK_HEIGHT_FALLBACK})`,
  };
}

export function composerDockHeightCSSValue(measuredPx: number): string | null {
  return measuredPx > 0 ? `${measuredPx}px` : null;
}