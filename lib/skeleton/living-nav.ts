// SOP: coaching only, never generate submission text
// Pure navigation state machine for the Living Skeleton dock.

export type LivingEditTarget =
  | { type: "edit"; sentencePos: number }
  | { type: "add"; insertAt: number };

export type LivingSkeletonNav =
  | { screen: "overview" }
  | { screen: "section"; sectionId: string }
  | { screen: "selected"; sectionId: string; sentencePos: number }
  | { screen: "compare"; sectionId: string; sentencePos: number }
  | {
      screen: "edit";
      sectionId: string;
      editTarget: LivingEditTarget;
      returnScreen: "section" | "selected" | "compare";
    };

export const OVERVIEW_NAV: LivingSkeletonNav = { screen: "overview" };

export function activeSectionIdOf(nav: LivingSkeletonNav): string | null {
  return nav.screen === "overview" ? null : nav.sectionId;
}

export function navCanStepBack(nav: LivingSkeletonNav): boolean {
  return nav.screen !== "overview";
}

/**
 * Toggle a section in the accordion (one section open at a time).
 * Tapping an empty section is a no-op. Tapping the currently open section collapses it.
 */
export function toggleSectionNav(
  nav: LivingSkeletonNav,
  sectionId: string,
  canExpand: boolean,
): LivingSkeletonNav {
  if (!canExpand) return nav;
  if (nav.screen !== "overview" && nav.sectionId === sectionId) {
    return OVERVIEW_NAV;
  }
  return { screen: "section", sectionId };
}

/** Open a specific section directly (e.g. from URL handoff). */
export function openSectionNav(sectionId: string): LivingSkeletonNav {
  return { screen: "section", sectionId };
}

/** Select a sentence inside an expanded section. */
export function selectSentenceNav(sectionId: string, sentencePos: number): LivingSkeletonNav {
  return { screen: "selected", sectionId, sentencePos };
}

/** Open the View ideas compare screen for the currently selected sentence. */
export function openCompareNav(nav: LivingSkeletonNav): LivingSkeletonNav {
  if (nav.screen !== "selected") return nav;
  return {
    screen: "compare",
    sectionId: nav.sectionId,
    sentencePos: nav.sentencePos,
  };
}

/** Open hand-edit for the currently selected or compared sentence. */
export function openEditNav(nav: LivingSkeletonNav): LivingSkeletonNav {
  if (nav.screen === "selected") {
    return {
      screen: "edit",
      sectionId: nav.sectionId,
      editTarget: { type: "edit", sentencePos: nav.sentencePos },
      returnScreen: "selected",
    };
  }
  if (nav.screen === "compare") {
    return {
      screen: "edit",
      sectionId: nav.sectionId,
      editTarget: { type: "edit", sentencePos: nav.sentencePos },
      returnScreen: "compare",
    };
  }
  return nav;
}

/** Open hand-add to insert a new sentence in a section. */
export function openAddNav(sectionId: string, insertAt: number): LivingSkeletonNav {
  return {
    screen: "edit",
    sectionId,
    editTarget: { type: "add", insertAt },
    returnScreen: "section",
  };
}

/** Saving a hand edit or added sentence returns directly to the Skeleton overview. */
export function afterSaveNav(): LivingSkeletonNav {
  return OVERVIEW_NAV;
}

/**
 * Step back one screen (header Back and Escape).
 * Returns null when already at overview, signaling the dock should close.
 */
export function stepBackNav(nav: LivingSkeletonNav): LivingSkeletonNav | null {
  switch (nav.screen) {
    case "overview":
      return null;
    case "section":
      return OVERVIEW_NAV;
    case "selected":
      return { screen: "section", sectionId: nav.sectionId };
    case "compare":
      return { screen: "selected", sectionId: nav.sectionId, sentencePos: nav.sentencePos };
    case "edit":
      if (nav.returnScreen === "compare" && nav.editTarget.type === "edit") {
        return {
          screen: "compare",
          sectionId: nav.sectionId,
          sentencePos: nav.editTarget.sentencePos,
        };
      }
      if (nav.returnScreen === "selected" && nav.editTarget.type === "edit") {
        return {
          screen: "selected",
          sectionId: nav.sectionId,
          sentencePos: nav.editTarget.sentencePos,
        };
      }
      return { screen: "section", sectionId: nav.sectionId };
  }
}
