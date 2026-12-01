/** Options can keep loading after Stage 2 opens. A save of the assignment cannot. */
export function blocksStageHandoff(action: string): boolean {
  return action !== "options";
}
