import { applyPageWordEstimates, formatLengthLabel } from "@/lib/assignment/pages-to-words";
import type { CitationStyle, LengthValue } from "@/lib/assignment/schema";
import { coerceDueDate } from "@/lib/papers/funding";

type AssignmentCorrectionPatch = {
  requiredLength?: string | null;
  dueDate?: string | null;
  citationStyle?: CitationStyle | null;
  citationStyleOther?: string | null;
  course?: string | null;
  formattingRules?: string[] | null;
};

export type ExtractedCorrections = {
  patch: AssignmentCorrectionPatch;
  correctedFields: string[];
  lengthValue: LengthValue | null;
  coercedDueDate: string | null;
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const CORRECTION_CUE =
  /\b(?:actually|instead|needs?\s+to\s+be|supposed\s+to\s+be|changed?\s+to|updated?\s+to|make\s+it|target|length|word\s+count|due|deadline|paper\s+is|essay\s+is|assignment\s+is|professor\s+said|teacher\s+said|syllabus|it'?s|its|minimum|at\s+least|max(?:imum)?|mla|apa|chicago|harvard|ieee|ama|turabian)\b/i;

function parseNumeric(raw: string): number {
  return Number.parseInt(raw.replace(/,/g, ""), 10);
}

function formatUtcIso(year: number, monthZero: number, day: number): string | null {
  const dt = new Date(Date.UTC(year, monthZero, day));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== monthZero ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt.toISOString().slice(0, 10);
}

function parseLengthFromText(text: string): LengthValue | null {
  const wordMatch = text.match(
    /\b(\d{1,2}(?:,\d{3})+|\d{3,5})\s*(?:(?:-|–|—|\bto\b)\s*(\d{1,2}(?:,\d{3})+|\d{3,5})\s*)?(?:-|\s)?words?\b/i,
  );
  if (wordMatch?.[1]) {
    const first = parseNumeric(wordMatch[1]);
    const second = wordMatch[2] ? parseNumeric(wordMatch[2]) : first;
    if (first >= 100 && second >= first && second <= 50_000) {
      const raw = wordMatch[2]
        ? `${first.toLocaleString("en-US")}–${second.toLocaleString("en-US")} words`
        : `${first.toLocaleString("en-US")} words`;
      return applyPageWordEstimates({ wordsMin: first, wordsMax: second, raw });
    }
  }

  const pageMatch = text.match(
    /\b(\d{1,2})\s*(?:(?:-|–|—|\bto\b)\s*(\d{1,2})\s*)?(?:-|\s)?pages?\b/i,
  );
  if (pageMatch?.[1]) {
    const first = parseNumeric(pageMatch[1]);
    const second = pageMatch[2] ? parseNumeric(pageMatch[2]) : first;
    if (first >= 1 && second >= first && second <= 60) {
      const raw = pageMatch[2] ? `${first}–${second} pages` : `${first} ${first === 1 ? "page" : "pages"}`;
      return applyPageWordEstimates({ pagesMin: first, pagesMax: second, raw });
    }
  }

  return null;
}

function normalizeCitation(raw: string): { style: CitationStyle; other?: string } | null {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (/\bapa(?:\s*(?:7|7th|style|format))?\b/i.test(clean)) return { style: "APA 7" };
  if (/\bmla(?:\s*(?:9|9th|8|8th|style|format))?\b/i.test(clean)) return { style: "MLA 9" };
  if (/\bchicago\b/i.test(clean)) {
    if (/\bauthor[\s-]*date\b/i.test(clean)) return { style: "Chicago 17 Author-Date" };
    return { style: "Chicago 17 Notes" };
  }
  if (/\bharvard\b/i.test(clean)) return { style: "Harvard" };
  if (/\bieee\b/i.test(clean)) return { style: "IEEE" };
  if (/\bama\b/i.test(clean)) return { style: "AMA" };
  if (/\bturabian\b/i.test(clean)) return { style: "other", other: "Turabian" };
  return null;
}

function resolveDueDateString(raw: string, referenceNow: Date): string | null {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return null;

  const directIso = clean.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (directIso?.[1]) return coerceDueDate(directIso[1]);

  const slashDate = clean.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slashDate?.[1] && slashDate[2]) {
    const month = Number.parseInt(slashDate[1], 10);
    const day = Number.parseInt(slashDate[2], 10);
    let year = referenceNow.getUTCFullYear();
    if (slashDate[3]) {
      const parsedYear = Number.parseInt(slashDate[3], 10);
      year = parsedYear < 100 ? 2000 + parsedYear : parsedYear;
    }
    const iso = formatUtcIso(year, month - 1, day);
    if (iso) return iso;
  }

  const monthDay = clean.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i,
  );
  if (monthDay?.[1] && monthDay[2]) {
    const monthKey = monthDay[1].toLowerCase();
    const monthNum = MONTHS[monthKey];
    const dayNum = Number.parseInt(monthDay[2], 10);
    if (monthNum !== undefined) {
      let year = monthDay[3] ? Number.parseInt(monthDay[3], 10) : referenceNow.getUTCFullYear();
      let candidate = formatUtcIso(year, monthNum, dayNum);
      if (!monthDay[3] && candidate) {
        const diffDays = (Date.parse(candidate) - referenceNow.getTime()) / 86_400_000;
        if (diffDays < -60) {
          year += 1;
          candidate = formatUtcIso(year, monthNum, dayNum);
        }
      }
      if (candidate) return candidate;
    }
  }

  const weekdayMatch = clean.match(
    /\b(next\s+)?(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)\b/i,
  );
  if (weekdayMatch?.[2]) {
    const targetDay = WEEKDAYS[weekdayMatch[2].toLowerCase()];
    if (targetDay !== undefined) {
      const refDay = referenceNow.getUTCDay();
      let delta = (targetDay - refDay + 7) % 7;
      if (delta === 0) delta = 7;
      if (weekdayMatch[1] && delta < 7) delta += 7;
      const target = new Date(
        Date.UTC(referenceNow.getUTCFullYear(), referenceNow.getUTCMonth(), referenceNow.getUTCDate() + delta),
      );
      return target.toISOString().slice(0, 10);
    }
  }

  return coerceDueDate(clean);
}

function extractDueDateFromMessage(message: string, referenceNow: Date): { raw: string; coerced: string | null } | null {
  const dueClause = message.match(
    /\b(?:due(?:\s+(?:date|by|on))?|deadline(?:\s+is)?|turn\s+it\s+in\s+(?:by|on))\s+([^.!?\n;]{2,48})/i,
  );
  if (!dueClause?.[1]) return null;
  const snippet = dueClause[1].split(/\b(?:and|in|using|for|with)\b/i)[0]?.replace(/[,\s]+$/, "").trim() ?? "";
  if (!snippet) return null;
  const coerced = resolveDueDateString(snippet, referenceNow);
  if (!coerced) return null;
  return { raw: snippet, coerced };
}

function extractFormattingRulesFromMessage(message: string): string[] {
  const rules: string[] = [];
  if (/\bdouble[\s-]?spaced?\b/i.test(message)) rules.push("Double-spaced");
  if (/\bsingle[\s-]?spaced?\b/i.test(message)) rules.push("Single-spaced");
  if (/\btimes\s+new\s+roman\b/i.test(message)) rules.push("Times New Roman");
  if (/\b(?:12[\s-]?(?:pt|point))\b/i.test(message)) rules.push("12-point font");
  if (/\b1[\s-]?inch\s+margins?\b/i.test(message)) rules.push("1-inch margins");
  if (/\brunning\s+head\b/i.test(message)) rules.push("Running head");
  if (/\btitle\s+page\b/i.test(message)) rules.push("Title page");
  return rules;
}

function extractCourseFromMessage(message: string): string | null {
  const m = message.match(/\b(?:course|class|for)\s+(?:is\s+)?([A-Z]{2,5}\s*\d{3}[A-Z]?)\b/);
  return m?.[1] ? m[1].replace(/\s+/g, " ").trim() : null;
}

export function extractAssignmentCorrections(input: {
  message: string;
  modelPatch?: {
    requiredLength?: string | null;
    dueDate?: string | null;
    citationStyle?: string | null;
    citationStyleOther?: string | null;
    course?: string | null;
    formattingRules?: string[] | null;
  } | null;
  now?: Date;
}): ExtractedCorrections {
  const message = input.message.replace(/\s+/g, " ").trim();
  const refNow = input.now ?? new Date();
  const model = input.modelPatch ?? null;
  const hasCue = CORRECTION_CUE.test(message);

  const patch: AssignmentCorrectionPatch = {};
  const correctedFields: string[] = [];
  let lengthValue: LengthValue | null = null;
  let coercedDueDate: string | null = null;

  const modelLength = typeof model?.requiredLength === "string" ? model.requiredLength.trim() : "";
  if (modelLength) {
    lengthValue = parseLengthFromText(modelLength) ?? { raw: modelLength };
    patch.requiredLength = formatLengthLabel(lengthValue);
    correctedFields.push("length");
  } else if (hasCue) {
    const parsedLen = parseLengthFromText(message);
    if (parsedLen) {
      lengthValue = parsedLen;
      patch.requiredLength = formatLengthLabel(parsedLen);
      correctedFields.push("length");
    }
  }

  const modelDue = typeof model?.dueDate === "string" ? model.dueDate.trim() : "";
  if (modelDue) {
    coercedDueDate = resolveDueDateString(modelDue, refNow);
    patch.dueDate = coercedDueDate ?? modelDue;
    correctedFields.push("dueDate");
  } else {
    const regexDue = extractDueDateFromMessage(message, refNow);
    if (regexDue) {
      coercedDueDate = regexDue.coerced;
      patch.dueDate = regexDue.coerced ?? regexDue.raw;
      correctedFields.push("dueDate");
    }
  }

  const modelStyle = typeof model?.citationStyle === "string" ? model.citationStyle.trim() : "";
  const normModelStyle = modelStyle ? normalizeCitation(modelStyle) : null;
  if (normModelStyle) {
    patch.citationStyle = normModelStyle.style;
    if (normModelStyle.other) patch.citationStyleOther = normModelStyle.other;
    correctedFields.push("citationStyle");
  } else if (hasCue) {
    const regexStyle = normalizeCitation(message);
    if (regexStyle) {
      patch.citationStyle = regexStyle.style;
      if (regexStyle.other) patch.citationStyleOther = regexStyle.other;
      correctedFields.push("citationStyle");
    }
  }

  const modelCourse = typeof model?.course === "string" ? model.course.trim() : "";
  if (modelCourse) {
    patch.course = modelCourse;
    correctedFields.push("course");
  } else if (hasCue) {
    const regexCourse = extractCourseFromMessage(message);
    if (regexCourse) {
      patch.course = regexCourse;
      correctedFields.push("course");
    }
  }

  const modelRules = Array.isArray(model?.formattingRules)
    ? model.formattingRules.map((r) => (typeof r === "string" ? r.trim() : "")).filter(Boolean)
    : [];
  const regexRules = hasCue ? extractFormattingRulesFromMessage(message) : [];
  const mergedRules = [...new Set([...modelRules, ...regexRules])];
  if (mergedRules.length > 0) {
    patch.formattingRules = mergedRules;
    correctedFields.push("formattingRules");
  }

  return {
    patch,
    correctedFields,
    lengthValue,
    coercedDueDate,
  };
}

export function applyCorrectionsToRequirements(
  existing: unknown,
  extracted: ExtractedCorrections,
): { nextRequirements: Record<string, unknown>; changedFields: string[] } {
  const base: Record<string, unknown> =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : { schemaVersion: "1.0" };
  if (!base.schemaVersion) base.schemaVersion = "1.0";

  const changedFields: string[] = [];
  const { patch, lengthValue, coercedDueDate } = extracted;

  if (lengthValue || patch.requiredLength) {
    const value = lengthValue ?? { raw: patch.requiredLength ?? undefined };
    base.length = {
      value,
      confidence: 1,
      source: "student_edited",
      confirmed: true,
    };
    changedFields.push("length");
  }

  if (patch.dueDate) {
    base.dueDate = {
      value: coercedDueDate ?? patch.dueDate,
      confidence: 1,
      source: "student_edited",
      confirmed: true,
    };
    changedFields.push("dueDate");
  }

  if (patch.citationStyle) {
    base.citationStyle = {
      value: patch.citationStyle,
      confidence: 1,
      source: "student_edited",
      confirmed: true,
    };
    if (patch.citationStyle === "other" && patch.citationStyleOther) {
      base.citationStyleOther = patch.citationStyleOther;
    } else {
      delete base.citationStyleOther;
    }
    changedFields.push("citationStyle");
  }

  if (patch.course) {
    base.course = {
      value: patch.course,
      confidence: 1,
      source: "student_edited",
      confirmed: true,
    };
    changedFields.push("course");
  }

  if (patch.formattingRules && patch.formattingRules.length > 0) {
    const prevRulesRaw = (base.formattingRules as { value?: unknown } | undefined)?.value;
    const prevRules = Array.isArray(prevRulesRaw)
      ? prevRulesRaw.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    const seen = new Set(prevRules.map((r) => r.toLowerCase()));
    const combined = [...prevRules];
    for (const rule of patch.formattingRules) {
      if (!seen.has(rule.toLowerCase())) {
        seen.add(rule.toLowerCase());
        combined.push(rule);
      }
    }
    base.formattingRules = {
      value: combined,
      confidence: 1,
      source: "student_edited",
      confirmed: true,
    };
    changedFields.push("formattingRules");
  }

  return { nextRequirements: base, changedFields };
}

export function buildPaperMetaPatchFromCorrections(extracted: ExtractedCorrections): {
  required_length?: string;
  due_date?: string;
  citation_style?: string;
  course?: string;
} {
  const out: {
    required_length?: string;
    due_date?: string;
    citation_style?: string;
    course?: string;
  } = {};

  if (extracted.lengthValue) {
    const label = formatLengthLabel(extracted.lengthValue);
    if (label && label !== "Not specified") out.required_length = label;
  } else if (extracted.patch.requiredLength) {
    out.required_length = extracted.patch.requiredLength;
  }

  const due = coerceDueDate(extracted.coercedDueDate ?? extracted.patch.dueDate);
  if (due) out.due_date = due;

  if (extracted.patch.citationStyle) {
    out.citation_style =
      extracted.patch.citationStyle === "other" && extracted.patch.citationStyleOther
        ? extracted.patch.citationStyleOther
        : extracted.patch.citationStyle;
  }

  if (extracted.patch.course) {
    out.course = extracted.patch.course;
  }

  return out;
}
