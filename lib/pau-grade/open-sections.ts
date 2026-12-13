import { savedDraftProse as studentDraftText } from "@/lib/papers/student-paper";

export function openSectionTitles(
  sections: { key: string; title: string; status?: string | null }[],
  drafts: Record<string, string | null | undefined>,
): string[] {
  const titles: string[] = [];
  for (const section of sections) {
    const status = section.status ?? "confirmed";
    if (status !== "confirmed") {
      titles.push(section.title.replace(/\s+/g, " ").trim());
      continue;
    }
    if (!studentDraftText(drafts, section.key).trim()) {
      titles.push(section.title.replace(/\s+/g, " ").trim());
    }
  }
  return titles;
}