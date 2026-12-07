// SOP: coaching only, never generate submission text

export type DraftSectionKind = "intro" | "body" | "counter" | "conclusion";

export function sectionKindOf(kind: string): DraftSectionKind {
  if (kind === "intro" || kind === "conclusion") return kind;
  if (kind === "counter" || kind === "counterargument") return "counter";
  return "body";
}

export function isBodyLike(kind: string): boolean {
  const k = sectionKindOf(kind);
  return k === "body" || k === "counter";
}