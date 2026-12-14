/**
 * Pau's words, as plain paragraphs. The chat shows her streamed text through this same function and the
 * server saves what it returns, so what streamed is what stays. It changes only formatting (markdown marks,
 * list bullets, spacing); it never removes a sentence.
 * // SOP: coaching only, never generate submission text
 */
export function pauParasFromText(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((p) =>
      p
        .replace(/^\s*(?:[-*–]|\d{1,2}[.)])\s+/, "• ")
        .replace(/[*#_`]+/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((p) => p.length > 0 && p !== "•");
}
