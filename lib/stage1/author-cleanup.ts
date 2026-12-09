const YEAR_TAIL = /[,\s]+(1[89]\d{2}|20\d{2})\s*$/;
const PAREN_YEAR_TAIL = /\s*\((1[89]\d{2}|20\d{2})\)\s*$/;

/** Remove a publication year accidentally captured in the author field. */
export function cleanCapturedAuthor(author: string | null | undefined): string | null {
  if (!author?.trim()) return null;
  return (
    author
      .replace(PAREN_YEAR_TAIL, "")
      .replace(YEAR_TAIL, "")
      .replace(/[,;]+\s*$/g, "")
      .trim() || null
  );
}

const TITLE_LEAD_IN =
  /^\s*(?:sources?|my sources?(?:\s+are)?|our sources?(?:\s+are)?|the readings are|readings are|my readings are)\s*:?\s*/i;

/** Drop conversational lead-ins accidentally captured as the title. */
export function cleanCapturedTitle(title: string | null | undefined): string | null {
  if (!title?.trim()) return null;
  return title.replace(TITLE_LEAD_IN, "").replace(/^["“]|["”]$/g, "").trim() || null;
}