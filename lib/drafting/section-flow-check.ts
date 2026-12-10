/** Flow check chip in main chat: only when the current section has at least one saved sentence. */
export function showSectionFlowCheckButton(savedSentenceCount: number): boolean {
  return savedSentenceCount > 0;
}