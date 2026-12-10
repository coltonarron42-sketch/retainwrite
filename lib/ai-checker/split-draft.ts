/** Split a pasted draft into Pau-grade sections using headings or paragraph thirds. */

export type AiCheckerDraftSection = {
  key: string;
  title: string;
  kind: string;
  status: "confirmed";
};

const KNOWN_HEADINGS = /^(?:introduction|intro|abstract|background|body|discussion|analysis|methods|results|conclusion|closing|works cited|references|bibliography)$/i;

function isSectionHeadingLine(line: string): boolean {
  const text = line.replace(/\s+/g, " ").trim();
  if (!text || text.length > 72) return false;
  if (/^#{1,6}\s+\S/.test(text)) return true;
  const bare = text.replace(/^#{1,6}\s+/, "").trim();
  if (KNOWN_HEADINGS.test(bare)) return true;
  if (/[.!?]$/.test(bare) && bare.split(/\s+/).length > 6) return false;
  if (/^[A-Z][A-Za-z0-9\s,'–—-]{1,58}$/.test(bare) && bare.split(/\s+/).length <= 9) return true;
  return false;
}

function headingTitle(line: string): string {
  const text = line.replace(/\s+/g, " ").trim();
  const fromMarkdown = text.replace(/^#{1,6}\s+/, "").trim();
  if (/^intro/i.test(fromMarkdown)) return "Introduction";
  if (/^concl/i.test(fromMarkdown)) return "Conclusion";
  if (/^references|^works cited|^bibliography/i.test(fromMarkdown)) return fromMarkdown;
  return fromMarkdown;
}

function sectionKind(title: string, index: number, total: number): string {
  const lower = title.toLowerCase();
  if (/intro/.test(lower)) return "intro";
  if (/concl/.test(lower) || /closing/.test(lower)) return "conclusion";
  if (/references|works cited|bibliography/.test(lower)) return "references";
  if (index === 0 && total > 1) return "intro";
  if (index === total - 1 && total > 2) return "conclusion";
  return "body";
}

function slugKey(title: string, index: number): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24);
  if (slug === "introduction" || slug === "intro") return "intro";
  if (slug === "conclusion") return "end";
  if (slug.startsWith("body")) return `body${index || 1}`;
  return slug ? `sec_${slug}` : `sec_${index}`;
}

/** Preserve paragraph breaks within section text. */
export function splitAiCheckerDraft(draftText: string): {
  sections: AiCheckerDraftSection[];
  drafts: Record<string, string>;
} {
  const normalized = draftText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { sections: [], drafts: {} };
  }

  const blocks = normalized.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  const headed: { title: string; text: string }[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    if (!currentTitle && !currentLines.length) return;
    const title = currentTitle ?? "Section";
    const text = currentLines.join("\n\n").trim();
    if (text) headed.push({ title, text });
    currentLines = [];
  };

  for (const block of blocks) {
    const firstLine = block.split("\n")[0] ?? block;
    const onlyHeading = block.split("\n").length === 1 && isSectionHeadingLine(firstLine);
    if (onlyHeading) {
      flush();
      currentTitle = headingTitle(firstLine);
      continue;
    }
    if (isSectionHeadingLine(firstLine)) {
      flush();
      currentTitle = headingTitle(firstLine);
      const rest = block.slice(firstLine.length).trim().replace(/^\n+/, "");
      if (rest) currentLines = [rest];
      continue;
    }
    if (!currentTitle) currentTitle = "Introduction";
    currentLines.push(block);
  }
  flush();

  let sections: { title: string; text: string }[];
  if (headed.length >= 2) {
    sections = headed;
  } else {
    const paragraphs = blocks.filter((block) => !isSectionHeadingLine(block.split("\n")[0] ?? ""));
    if (paragraphs.length >= 3) {
      const intro = paragraphs[0]!;
      const end = paragraphs[paragraphs.length - 1]!;
      const bodyParas = paragraphs.slice(1, -1);
      sections = [
        { title: "Introduction", text: intro },
        ...bodyParas.map((text, index) => ({
          title: bodyParas.length === 1 ? "Body" : `Body ${index + 1}`,
          text,
        })),
        { title: "Conclusion", text: end },
      ];
    } else if (paragraphs.length === 2) {
      sections = [
        { title: "Introduction", text: paragraphs[0]! },
        { title: "Conclusion", text: paragraphs[1]! },
      ];
    } else {
      sections = [{ title: "Introduction", text: paragraphs[0] ?? normalized }];
    }
  }

  const outSections: AiCheckerDraftSection[] = [];
  const drafts: Record<string, string> = {};
  const usedKeys = new Set<string>();
  sections.forEach((row, index) => {
    let key = slugKey(row.title, index);
    if (usedKeys.has(key)) key = `${key}_${index}`;
    usedKeys.add(key);
    const kind = sectionKind(row.title, index, sections.length);
    outSections.push({ key, title: row.title, kind, status: "confirmed" });
    drafts[key] = row.text;
  });
  return { sections: outSections, drafts };
}