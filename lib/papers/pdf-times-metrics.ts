/** Times-Roman glyph widths (thousandths of em) for PDF Type1 /F1 12 Tf. */

const TIMES_ROMAN_WIDTHS: Record<number, number> = {
  32: 250,
  33: 333,
  34: 408,
  35: 500,
  36: 500,
  37: 833,
  38: 778,
  39: 180,
  40: 333,
  41: 333,
  42: 500,
  43: 564,
  44: 250,
  45: 333,
  46: 250,
  47: 278,
  48: 500,
  49: 500,
  50: 500,
  51: 500,
  52: 500,
  53: 500,
  54: 500,
  55: 500,
  56: 500,
  57: 500,
  58: 278,
  59: 278,
  60: 564,
  61: 564,
  62: 564,
  63: 444,
  64: 921,
  65: 722,
  66: 667,
  67: 667,
  68: 722,
  69: 611,
  70: 556,
  71: 722,
  72: 722,
  73: 333,
  74: 389,
  75: 722,
  76: 611,
  77: 889,
  78: 722,
  79: 722,
  80: 667,
  81: 722,
  82: 667,
  83: 556,
  84: 611,
  85: 722,
  86: 722,
  87: 944,
  88: 722,
  89: 722,
  90: 611,
  91: 333,
  92: 278,
  93: 333,
  94: 469,
  95: 500,
  96: 333,
  97: 444,
  98: 500,
  99: 444,
  100: 500,
  101: 444,
  102: 333,
  103: 500,
  104: 500,
  105: 278,
  106: 278,
  107: 500,
  108: 278,
  109: 778,
  110: 500,
  111: 500,
  112: 500,
  113: 500,
  114: 333,
  115: 389,
  116: 278,
  117: 500,
  118: 500,
  119: 722,
  120: 500,
  121: 500,
  122: 444,
  123: 480,
  124: 200,
  125: 480,
  126: 541,
};

export function pdfTimesRomanTextWidth(text: string, fontSizePt = 12): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const glyph = TIMES_ROMAN_WIDTHS[code] ?? 500;
    width += (glyph / 1000) * fontSizePt;
  }
  return width;
}

export function pdfCenteredX(text: string, pageWidth = 612, fontSizePt = 12): number {
  return (pageWidth - pdfTimesRomanTextWidth(text, fontSizePt)) / 2;
}

/** Wrap a single line so centered text stays within 1-inch side margins (72 pt). */
export function pdfCenteredWrapLines(
  text: string,
  maxWidthPt = 468,
  fontSizePt = 12,
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (pdfTimesRomanTextWidth(next, fontSizePt) > maxWidthPt && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}