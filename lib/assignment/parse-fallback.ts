import { isSourcesLine } from "@/lib/copy/sentences";
import { otherStyleName } from "@/lib/assignment/flat-parse";
import { labeledValue, plausibleTopic } from "@/lib/assignment/plausible";
import {
  applyPageWordEstimates,
} from "@/lib/assignment/pages-to-words";
import {
  extractUrlsFromText,
  mergeProvidedSources,
} from "@/lib/assignment/provided-sources";
import {
  emptyRequirements,
  extractedField,
  type AssignmentRequirements,
  type CitationStyle,
  type LengthValue,
} from "@/lib/assignment/schema";
import { dropInvalidEvidence } from "@/lib/assignment/evidence";

/**
 * Rule-based assignment parse used when Grok is unavailable.
 * // SOP: coaching only, never generate submission text
 */
function isFormatTopic(value: string): boolean {
  const text = value.replace(/\s+/g, " ").trim();
  if (/^\(?\d{3,5}\s*words?\)?/i.test(text)) return true;
  const hits = text.match(/\b(words?|pages?|double|spaced|mla|apa|chicago|format|spacing|font|margin)\b/gi) ?? [];
  return hits.length >= 2 && !/\b(how|why|should|affect|social|health|argue|explain|discuss)\b/i.test(text);
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};

const SPOKEN_NUMBER = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty";

/** "about two pages", "a page", "half a page", "one and a half pages", "twenty words". */
export function lengthFromWords(text: string): { wordsMin?: number; wordsMax?: number; pagesMin?: number; pagesMax?: number; raw: string } | null {
  const raw = text.replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const oneAndHalf = raw.match(/\b(?:one\s+and\s+a\s+half\s+pages?|a\s+page\s+and\s+a\s+half)\b/i);
  if (oneAndHalf) return { pagesMin: 1.5, pagesMax: 1.5, raw: oneAndHalf[0] };
  const half = raw.match(/\bhalf(?:\s+a)?\s+pages?\b/i);
  if (half) return { pagesMin: 0.5, pagesMax: 0.5, raw: half[0] };
  const aPage = raw.match(/\ba\s+pages?\b/i);
  if (aPage) return { pagesMin: 1, pagesMax: 1, raw: aPage[0] };
  const pages = raw.match(new RegExp(`\\b(${SPOKEN_NUMBER})\\s+pages?\\b`, "i"));
  if (pages) {
    const n = NUMBER_WORDS[pages[1]!.toLowerCase()];
    if (n) return { pagesMin: n, pagesMax: n, raw: pages[0] };
  }
  const words = raw.match(new RegExp(`\\b(${SPOKEN_NUMBER})\\s+words?\\b`, "i"));
  if (words) {
    const n = NUMBER_WORDS[words[1]!.toLowerCase()];
    if (n) return { wordsMin: n, wordsMax: n, raw: words[0] };
  }
  return null;
}

/**
 * Items after a "Label:" heading: the rest of that line split as a list, or
 * when it is empty, the following lines until a blank line or another label.
 */
function labeledList(text: string, label: RegExp): { items: string[]; evidence: string } | null {
  const lines = text.split(/\r?\n/);
  const head = new RegExp(`^[ \\t]*${label.source}[ \\t]*:[ \\t]*(.*)$`, "i");
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i]!.match(head);
    if (!match) continue;
    const rest = match[1]!.trim();
    if (rest) return { items: splitInlineList(rest), evidence: lines[i]!.trim().slice(0, 200) };
    const items: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j]!.trim();
      if (!line) {
        if (items.length) break;
        continue;
      }
      if (/^[A-Za-z][A-Za-z /]{1,30}:\s*\S/.test(line) && !/^[-•*]/.test(line)) break;
      items.push(line.replace(/^[-•*\d.)\s]+/, "").trim());
    }
    if (items.length) return { items, evidence: [lines[i]!.trim(), ...items].join("\n").slice(0, 200) };
  }
  return null;
}

function numberWord(value: string): number | undefined {
  const n = Number(value);
  if (Number.isFinite(n)) return n;
  return NUMBER_WORDS[value.toLowerCase()];
}

/** "this question", "the prompt": a pointer back to the prompt, not a topic. */
export function isPlaceholderTopic(value: string): boolean {
  const text = value.replace(/\s+/g, " ").trim().toLowerCase().replace(/[.,;:!?]+$/, "");
  return /^(?:this|that|the|your|my|a|an)\s+(?:question|topic|prompt|issue|assignment|essay|paper|subject|position)$/.test(text) || /^(?:it|this|that)$/.test(text);
}

/** Split "A (25 pts), B (30 pts)" or "A; B; C" into trimmed items. */
function splitInlineList(value: string): string[] {
  const sep = value.includes(";") ? /;/ : /,(?![^()]*\))/;
  return value
    .split(sep)
    .map((part) => part.trim().replace(/\.$/, "").trim())
    .filter((part) => part.length > 1)
    .slice(0, 20);
}

export function parseAssignmentFallback(
  rawText: string,
  options?: { allowTopicAndDueDateGuess?: boolean },
): AssignmentRequirements {
  const text = rawText.trim();
  const req = emptyRequirements();
  if (!text) return req;

  const lower = text.toLowerCase();

  // Length: pages or words
  const pageRange = text.match(
    /(\d+)\s*[–-]\s*(\d+)\s*[- ]?\s*(?:pages?|pp\.?)\b/i,
  );
  // "3 pages", "3-page", "3 page"
  const pageSingle = text.match(/\b(\d+)\s*[- ]?\s*(?:pages?|pp\.?)\b/i);
  // "1,200–1,500 words": never read the "500" out of "1,500".
  const NUM = "(\\d{1,2},\\d{3}|\\d{3,5})";
  const lengthLine = labeledValue(text, ["length", "word count", "required length"]);
  const lengthSource = lengthLine && /\d/.test(lengthLine) ? lengthLine : text;
  const wordRange = lengthSource.match(new RegExp(`(?<![\\d,])${NUM}\\s*(?:[–-]|to)\\s*${NUM}\\s*words?\\b`, "i"));
  const wordSingle = lengthSource.match(new RegExp(`(?<![\\d,.–-])${NUM}\\s*words?\\b`, "i"));
  const num = (value: string) => Number(value.replace(/,/g, ""));

  let length: LengthValue = { raw: undefined };
  if (wordRange) {
    length = {
      wordsMin: num(wordRange[1]!),
      wordsMax: num(wordRange[2]!),
      raw: wordRange[0],
    };
  } else if (wordSingle) {
    const n = num(wordSingle[1]!);
    length = { wordsMin: n, wordsMax: n, raw: wordSingle[0] };
  } else if (pageRange) {
    length = {
      pagesMin: Number(pageRange[1]),
      pagesMax: Number(pageRange[2]),
      raw: pageRange[0],
    };
  } else if (pageSingle) {
    const n = Number(pageSingle[1]);
    length = { pagesMin: n, pagesMax: n, raw: pageSingle[0] };
  } else {
    const spoken = lengthFromWords(text);
    if (spoken) length = { ...spoken };
  }
  length = applyPageWordEstimates(length);
  if (length.raw || length.pagesMin || length.wordsMin) {
    req.length = extractedField(length, lengthSource === text ? 0.6 : 0.85, length.raw, {
      method: "paste",
      excerpt: length.raw?.slice(0, 200),
    });
  }

  // Citation style
  const citationMap: { re: RegExp; style: CitationStyle; evidence: string }[] = [
    { re: /\bAPA\s*6(?:th)?(?:\s*ed\.?)?/i, style: "APA 7", evidence: "APA 6th ed." },
    { re: /\bAPA\s*7\b/i, style: "APA 7", evidence: "APA 7" },
    { re: /\bAPA\b/i, style: "APA 7", evidence: "APA" },
    { re: /\bMLA\s*9\b/i, style: "MLA 9", evidence: "MLA 9" },
    { re: /\bMLA\b/i, style: "MLA 9", evidence: "MLA" },
    { re: /\bChicago\b/i, style: "Chicago 17 Author-Date", evidence: "Chicago" },
    { re: /\bHarvard\b/i, style: "Harvard", evidence: "Harvard" },
    { re: /\bIEEE\b/i, style: "IEEE", evidence: "IEEE" },
    { re: /\bAMA\b/i, style: "AMA", evidence: "AMA" },
  ];
  for (const row of citationMap) {
    const m = text.match(row.re);
    if (m) {
      req.citationStyle = extractedField(row.style, 0.85, m[0], {
        method: "paste",
        excerpt: m[0],
      });
      break;
    }
  }
  if (req.citationStyle.value == null) {
    const turabian = text.match(/\bTurabian(?:\s+\d+(?:th)?(?:\s*ed\.?)?)?\b/i);
    if (turabian) {
      req.citationStyle = extractedField("other" as CitationStyle, 0.85, turabian[0], {
        method: "paste",
        excerpt: turabian[0],
      });
      req.citationStyleOther = "Turabian";
    }
  }
  // A style outside the list, written on a labeled line ("Citation style: ASA"):
  // keep its name as "other" so the read-back and the paper say ASA (QA 11:48 #9).
  if (req.citationStyle.value == null) {
    const line = text.match(/\b(?:citation|citations|documentation|reference)\s+(?:style|format)\s*[:\-–][^\n.;]{2,60}/i);
    const named = line ? otherStyleName(line[0]) : null;
    if (named) {
      req.citationStyle = extractedField("other" as CitationStyle, 0.8, line![0], { method: "paste", excerpt: line![0] });
      req.citationStyleOther = named;
    }
  }

  const allowGuesses = options?.allowTopicAndDueDateGuess !== false;

  // An explicit due line is extracted. A missing date is never invented.
  // The date must be written in the text (with or without a year).
  const due = text.match(
    /\b(?:due(?:\s+date)?|deadline)\s*(?::|on|by)?\s+((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})/i,
  );
  if (due) {
    req.dueDate = extractedField(due[1], 0.7, due[0]);
  }

  // Course-ish line
  const course =
    text.match(/^\s*(?:course|class)\s*:\s*(.{2,80}?)\s*$/im) ??
    text.match(
      /\b((?:ENGL|ENG|HIST|BIO|CHEM|PSYC|PSY|SOC|MATH|CS|ECON)\s*\d{2,4}[A-Z]?)\b/i,
    ) ??
    // Any department code at the start of a line, e.g. "PHIL 230", "NURS-310".
    text.match(/^\s*([A-Z]{2,5}[ -]?\d{3,4}[A-Z]?)\b/m) ??
    // A subject name plus a course number, e.g. "English 101 - Argument Essay".
    // Not a date like "February 28".
    text.match(
      /\b((?!(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\b)(?:[A-Z][a-z]+\s){1,3}\d{3,4}[A-Z]?)\b/,
    );
  if (course) {
    const name = course[1].trim();
    req.course = extractedField(name, 0.8, name);
  }

  // Paper type
  if (/\bresearch paper\b/i.test(text)) {
    req.paperType = extractedField("research paper", 0.8, "research paper");
  } else if (/\bargumentative essay\b/i.test(text)) {
    req.paperType = extractedField("argumentative essay", 0.85, "argumentative essay");
  } else if (/\bliterature review\b/i.test(text)) {
    req.paperType = extractedField("literature review", 0.8, "literature review");
  } else if (/\b(essay|analysis|reflection)\b/i.test(text)) {
    const kind = text.match(/\b(essay|analysis|reflection)\b/i)?.[1] ?? "essay";
    req.paperType = extractedField(kind.toLowerCase(), 0.7, kind);
  }

  const labeledTopic = labeledValue(text, ["topic", "essay topic", "paper topic", "research topic"]);
  const asked = text.match(
    /\b(?:write(?:\s+a(?:n)?)?(?:\s+\d+[–-]?\d*\s*page)?\s+(?:paper|essay|analysis)?\s*)?(?:about|on|analyz(?:e|ing)|discuss|argue(?:\s+that)?)\s+([^.!?\n]{12,160})(?:[.!?\n]|$)/i,
  );
  if (labeledTopic && plausibleTopic(labeledTopic)) {
    req.topic = extractedField(labeledTopic.slice(0, 180), 0.8, labeledTopic.slice(0, 120));
  } else if (asked?.[1] && !isFormatTopic(asked[1]) && !isPlaceholderTopic(asked[1]) && plausibleTopic(asked[1])) {
    req.topic = extractedField(asked[1].trim().slice(0, 180), 0.6, asked[0].slice(0, 120));
  }
  // A question sentence, even when the line keeps going ("Prompt: Should …? Write …").
  const labeledQuestion = labeledValue(text, ["prompt question", "prompt", "essay question", "question"]);
  const question = labeledQuestion && /\?\s*$/.test(labeledQuestion) && labeledQuestion.split(/\s+/).length >= 5
    ? labeledQuestion
    : text.split(/\n/)
    .map((line) => line.trim().replace(/^(?:question|prompt|essay prompt|assignment)\s*:\s*/i, ""))
    .flatMap((line) => line.match(/[^.!?]*\?/g) ?? [])
    .map((sentence) => sentence.trim())
    .find((sentence) => sentence.split(/\s+/).length >= 6 && !isFormatTopic(sentence) && !isSourcesLine(sentence));
  if (question) {
    req.promptQuestion = extractedField(question.slice(0, 400), 0.7, question.slice(0, 120));
  }
  // "Write a 2-page response paper in APA" is the assignment they pasted.
  // Ask them to paste the prompt only when this line is missing too.
  if (!req.topic.value && !req.promptQuestion.value) {
    const wrote = text.match(/\bwrite\s+(?:a|an)\s+[^.!?\n]{8,200}/i);
    if (wrote && !isPlaceholderTopic(wrote[0])) {
      const line = wrote[0].replace(/\s+/g, " ").trim();
      req.promptQuestion = extractedField(line.slice(0, 400), 0.66, line.slice(0, 120));
    }
  }

  // First-line topic guesses and due dates are not used in production.
  if (allowGuesses && !req.topic.value) {
    const writeAbout = text.match(
      /\b(?:write(?:\s+a(?:n)?)?\s+(?:paper|essay)?\s+)?(?:about|on|analyz(?:e|ing)|discuss|argue)\s+(.{20,140}?)(?:[.!?\n]|$)/i,
    );
    if (writeAbout && !isPlaceholderTopic(writeAbout[1])) {
      req.topic = extractedField(writeAbout[1].trim(), 0.65, writeAbout[0].slice(0, 80));
    } else {
      const firstLine = text
        .split(/\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 20);
      if (firstLine) {
        req.topic = extractedField(firstLine.slice(0, 160), 0.4, firstLine.slice(0, 80));
      }
    }
  }

  // Required sources
  const sources = text.match(
    /\b(?:at least[ \t]+|a minimum of[ \t]+|minimum of[ \t]+)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)[ \t]+(?:(?:credible|scholarly|academic|peer[- ]reviewed|reliable|outside|primary|secondary)[ \t]+)*(?:sources|references|citations|articles|studies|works|leaders)\b[^.\n]*/i,
  );
  if (sources) {
    const types = sources[0].trim();
    req.requiredSources = extractedField(
      {
        countMin: numberWord(sources[1]),
        scholarlyRequired: /scholarly|peer[- ]reviewed|academic/i.test(types),
        types,
      },
      0.75,
      types,
    );
  } else if (/scholarly/i.test(lower)) {
    req.requiredSources = extractedField(
      { scholarlyRequired: true, notes: "Scholarly sources mentioned" },
      0.5,
      "scholarly",
    );
  }

  // Rubric: "Rubric: Thesis (25 pts), Evidence (30 pts)" on one line, or a
  // "Rubric:" heading followed by one criterion per line.
  const rubric = labeledList(text, /(?:rubric|grading(?: criteria)?|criteria)/);
  if (rubric) {
    const criteria = rubric.items
      .map((item) => {
        const weight = item.match(/\(?\s*(\d{1,3})\s*(?:pts?|points?|%)\s*\)?/i);
        const name = item
          .replace(/\(?\s*\d{1,3}\s*(?:pts?|points?|%)\s*\)?/i, "")
          .replace(/\s*[-–:]\s*$/, "")
          .trim();
        return name ? { name, ...(weight ? { weight: Number(weight[1]) } : {}) } : null;
      })
      .filter((c): c is { name: string; weight?: number } => Boolean(c));
    if (criteria.length) {
      req.rubricCriteria = extractedField(criteria, 0.75, rubric.evidence);
    }
  }

  // Sections / structure: "Sections: Introduction; Body; Conclusion" or a list.
  const sections = labeledList(text, /(?:sections?|structure|organization|outline)/);
  if (sections?.items.length) {
    req.structuralRequirements = extractedField(sections.items, 0.75, sections.evidence);
  }

  // Formatting rules written in the text.
  const formatting = [
    text.match(/\b\d{1,2}\s*-?\s*(?:pt|point)\s+[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3}/)?.[0],
    text.match(/\b(?:double|single|1\.5)[- ]spaced\b/i)?.[0],
    text.match(/\b1[- ]inch margins?\b/i)?.[0],
  ].filter((rule): rule is string => Boolean(rule));
  if (formatting.length) {
    req.formattingRules = extractedField(formatting, 0.7, formatting[0]);
  }

  // AI policy
  if (/\b(?:do not|don't|must not|may not)\s+use\s+AI\b/i.test(text) || /\bno AI\b/i.test(text)) {
    req.aiPolicy = extractedField("forbidden", 0.9, "no AI");
  } else if (/\bAI (?:is )?(?:allowed|permitted)\b/i.test(text)) {
    req.aiPolicy = extractedField("allowed", 0.85, "AI allowed");
  }

  // Provided readings / links from corpus URLs
  const urls = extractUrlsFromText(text);
  const linkMarkers = [
    ...text.matchAll(/\[Link provided[^\]]*\]:\s*(\S+)/gi),
  ].map((m) => m[1]);
  const provided = mergeProvidedSources([
    ...urls.map((url) => ({ url, origin: "document_text" as const })),
    ...linkMarkers.map((url) => ({ url, origin: "manual" as const })),
  ]);
  if (provided.length) {
    const field = extractedField(provided, 0.7, provided[0].url);
    req.providedReadings = field;
    req.providedSources = field;
  }

  const instructor = text.match(
    /^[ \t]*(?:instructor|professor|teacher|lecturer)\s*:\s*([^\n]{2,80})\s*$/im,
  );
  if (instructor) {
    req.instructor = extractedField(instructor[1].trim(), 0.7, instructor[0].trim());
  }

  // Strip invalid evidence
  for (const key of Object.keys(req) as (keyof AssignmentRequirements)[]) {
    const field = req[key];
    if (field && typeof field === "object" && "rawEvidence" in field) {
      // @ts-expect-error indexed assign
      req[key] = dropInvalidEvidence(field, text);
    }
  }

  return req;
}
