// SOP: coaching only, never generate submission text

export const PAU_GRADE_INK_RED = "#C62828";
export const PAU_GRADE_INK_BLUE = "#1F4FA3";

export type PauGradeInkTone = "red" | "blue";

export type PauGradeInkChoice = {
  ink: PauGradeInkTone;
  color: typeof PAU_GRADE_INK_RED | typeof PAU_GRADE_INK_BLUE;
  blueNote: string | null;
};

/** Approved blue-ink note (singular vs plural open sections). */
export function blueInkIncompleteNote(openSectionTitles: string[]): string {
  if (openSectionTitles.length === 0) return "";
  const names =
    openSectionTitles.length === 1
      ? openSectionTitles[0]!
      : openSectionTitles.join(", ");
  return `Blue ink: this draft isn't complete yet. Still open: ${names}.`;
}

export function pauGradeInkChoice(openSectionTitles: string[] | null | undefined): PauGradeInkChoice {
  const open = (openSectionTitles ?? []).map((title) => title.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (open.length > 0) {
    return {
      ink: "blue",
      color: PAU_GRADE_INK_BLUE,
      blueNote: blueInkIncompleteNote(open),
    };
  }
  return { ink: "red", color: PAU_GRADE_INK_RED, blueNote: null };
}

/** PDF graphics color operators (0–1 RGB). */
export function pdfInkRgb(color: PauGradeInkChoice["color"]): [number, number, number] {
  if (color === PAU_GRADE_INK_BLUE) return [31 / 255, 79 / 255, 163 / 255];
  return [198 / 255, 40 / 255, 40 / 255];
}