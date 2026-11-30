/** Screen-reader progress on the edit page. A Ready paper is not in progress. */
export function draftProgressLabel(index: number, count: number, ready: boolean): string | null {
  if (ready || count < 1) return null;
  return `Paragraph ${index + 1} of ${count} in progress`;
}
