const YEAR_TAIL = /[,\s]+(1[89]\d{2}|20\d{2})\s*$/;

/** Remove a publication year accidentally captured in the author field. */
export function cleanCapturedAuthor(author: string | null | undefined): string | null {
  if (!author?.trim()) return null;
  return author.replace(YEAR_TAIL, "").replace(/[,;.\s]+$/g, "").trim() || null;
}