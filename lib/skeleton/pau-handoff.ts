/** Active Edit-with-Pau focus: one sentence in one section. */
export type SkeletonPauHandoff = {
  paperId: string;
  sectionKey: string;
  sectionTitle: string;
  sentenceIndex: number;
  sentenceText: string;
  /** Section prose at handoff time (for replace + undo context). */
  sectionProse: string;
  /** Unsaved text carried from the Skeleton edit box into the composer. */
  composerSeed: string;
};

export function skeletonHandSectionHref(paperId: string, sectionKey: string, _paperStage: number): string {
  return `/app/papers/${paperId}/chat?skeletonSection=${encodeURIComponent(sectionKey)}`;
}