/**
 * Sentence splitting that does not break on common abbreviations
 * ("Prof. Dana Ruiz", "the U.S. Senate", "e.g. sleep", "Dr. Kim").
 * Shared by read-aloud and any place that splits text into bubbles.
 */
const HOLD = "\u2024"; // one-dot leader stands in for a protected period
const HOLD_SPACE = "\uE000"; // protected whitespace before a trailing citation
const HOLD_BREAK = "\uE001"; // explicit sentence break after a periodless trailing citation

// Parenthetical citation containing a 4-digit year (1500-2099 with optional letter) or n.d.
const CITATION_PAREN_RE =
  /\([^()]*?(?:\b(?:1[5-9]\d{2}|20\d{2})[a-z]?\b|\b[nN]\.[dD]\.?(?![A-Za-z]))[^()]*?\)/g;
// Trailing citation after a sentence terminal mark: keep attached, break cleanly before a following sentence.
const TRAILING_CITATION_RE =
  /([.?!][”"')\]]*)(\s+)(\([^()]*?(?:\b(?:1[5-9]\d{2}|20\d{2})[a-z]?\b|\b[nN]\u2024[dD]\u2024?(?![A-Za-z]))[^()]*?\))([.?!][”"')\]]*)?(?=\s*$|\s+[A-Z“"‘'\[\(])/g;

// Always part of a name/phrase: never end a sentence after these.
const TITLES = /\b(vs|v|cf|Hon|Bros|Eq|Ch|Sec|Prof|Dr|Mr|Mrs|Ms|Mx|St|Mt|Jr|Sr|Rev|Gen|Sen|Rep|Gov|Capt|Lt|Col|Sgt|Fr|Vol|pp|fig|approx|dept|Ave|Blvd|Inc|Ltd|Co|Corp)\.(?=\s)/g;
// Month abbreviations before a day number: "Dec. 5".
const MONTHS = /\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.(?=\s+\d)/g;
// Dotted abbreviations: U.S., U.K., e.g., i.e., a.m., p.m., Ph.D.
const DOTTED = /\b(?:[A-Za-z]\.){2,}(?=\s)/g;
// "etc." only when the text clearly continues (lower-case or a digit next).
const SOFT = /\b(etc|al)\.(?=\s+[a-z0-9(])/g;
// A middle initial: "John F. Kennedy".
const INITIAL = /\b([A-Z])\.(?=\s+[A-Z][a-z])/g;

function protect(text: string): string {
  return text
    .replace(CITATION_PAREN_RE, (m) => m.replace(/\./g, HOLD))
    .replace(
      TRAILING_CITATION_RE,
      (_m, endMark: string, gap: string, cite: string, afterMark?: string) =>
        `${endMark}${gap.replace(/\s/g, HOLD_SPACE)}${cite}${afterMark ?? HOLD_BREAK}`,
    )
    .replace(DOTTED, (m) => m.replace(/\./g, HOLD))
    .replace(TITLES, (m) => m.replace(".", HOLD))
    .replace(MONTHS, (m) => m.replace(".", HOLD))
    .replace(SOFT, (m) => m.replace(".", HOLD))
    .replace(INITIAL, (m) => m.replace(".", HOLD));
}

function restore(text: string): string {
  return text
    .split(HOLD)
    .join(".")
    .split(HOLD_SPACE)
    .join(" ")
    .split(HOLD_BREAK)
    .join("");
}

export function splitSentences(text: string): string[] {
  return protect(text)
    .split(/(?<=[.?!][”"')\]]*)\s+|\uE001\s+/)
    .map((part) => restore(part).trim())
    .filter(Boolean);
}
