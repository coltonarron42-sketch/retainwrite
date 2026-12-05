import { tidyQuotePunct } from "@/lib/copy/quote-punct";
import { asHeading, isClauseTopic, isQuestionTopic, topicMidSentence, topicRef, topicSearchTerms } from "@/lib/copy/topic-phrase";
import { clipWords } from "@/lib/copy/clip";
// SOP: coaching only, never generate submission text

import type { LeadCandidate } from "@/lib/coaching/leadBatch";
import { sourcePlace, sourcePlaceRank } from "@/lib/coach/source-quality";
import { keptIdeas } from "@/lib/coaching/thin";

const GENERIC_TITLES = [
  "a source your field usually cites",
  "a second example from the same field",
  "a case your rubric can score",
  "a school jazz band director",
];

/** Prefer the confirmed topic or prompt over a file title or a placeholder. */
export function coachingSubject(input: {
  confirmedTopic?: string | null;
  confirmedPrompt?: string | null;
  concept?: string | null;
  assignmentText?: string | null;
}): string {
  const confirmed = input.confirmedTopic?.trim() || input.confirmedPrompt?.trim();
  if (confirmed && !/^(soc\s+\d+|the assigned concept|the concept)$/i.test(confirmed)) {
    return clipWords(confirmed, 140);
  }
  const concept = input.concept?.trim() ?? "";
  if (concept && !/^(the assigned concept|the concept)$/i.test(concept)) return clipWords(concept, 140);
  const fromText = topicLabel(null, input.assignmentText ?? "");
  if (fromText && !/^soc\s+\d+/i.test(fromText)) return fromText;
  return clipWords(confirmed, 140) || "your topic";
}

/** Course-title leads are not something a student can look up. */
/** True when a "lead" is really the student's own claim. That is not a source. */
export function isOwnIdeaLead(name: string, ideas: string[]): boolean {
  const n = name.replace(/\s+/g, " ").trim().toLowerCase();
  if (!n) return false;
  if (/^you wrote\b/i.test(name)) return true;
  return ideas.some((idea) => {
    const a = idea.replace(/\s+/g, " ").trim().toLowerCase();
    if (a.length < 8) return false;
    return n === a || n.includes(a) || a.includes(n);
  });
}

export function visibleSourceLead(lead: string | null | undefined): string | null {
  const text = lead?.trim() ?? "";
  if (!text) return null;
  if (/^research on\b/i.test(text) && /\b(soc\s+\d+|argumentative essay|the assigned concept|your topic)\b/i.test(text)) {
    return null;
  }
  if (/^(soc\s+\d+|the assigned concept|your topic)\b/i.test(text)) return null;
  // QA 1:11 AM #8: a coaching question she asked ("You wrote “…” — what bigger stakes…?") is
  // never shown as a thing to look up.
  if (/\?["”’)]?\s*$/.test(text) || /^you wrote\b/i.test(text) || /^(what|which|how|why|who|when|where|could|should|would|does|do|is|are)\b/i.test(text)) return null;
  return text;
}

/** QA 7:02 AM: JSTOR doesn't carry course textbooks, so never point a textbook search there. */
export const TEXTBOOK_TERM = /\b(textbook|chapter|ch\.|edition|northouse|theory and practice|course reading|assigned reading)\b/i;
export function searchWhere(term: string): string {
  return TEXTBOOK_TERM.test(term) ? "Google Scholar or your school library" : "JSTOR, Google Scholar, or your school library";
}

export function sourceSearchDirections(topic: string, _note?: string): string {
  const subject = topicSearchTerms(topic);
  const term = subject ? searchPhrase(subject) : "";
  const where = term
    ? `Try “${term}” in ${searchWhere(term)}, then add a word or two of your own.`
    : "Try a few words from your topic in JSTOR, Google Scholar, or your school library.";
  return `What would you search first? ${where} Look for a peer-reviewed study or a report you can open, then check the author and the date. This is a direction, not a sentence to paste.`;
}

/** The topic inside our own sentence ("This assignment teaches how…"). */
export function subjectMidSentence(subject: string): string {
  return topicMidSentence(subject);
}

/**
 * The Stance opener's purpose line. A subject that is really a question
 * ("whether high schools should start later") is something to argue, not a
 * lesson that "teaches" (QA 2:08 #7d).
 */
export function assignmentPurposeLine(subject: string): string {
  if (isTitleLike(subject)) return "Here's what your paper has to do, in plain words, and what you'll decide in this stage.";
  const mid = topicMidSentence(subject).replace(/[\s.?!]+$/, "");
  if (/^(whether|if)\b/i.test(mid)) return `This assignment asks you to argue ${mid.replace(/^if\b/i, "whether")}.`;
  if (/^(to what extent|how far)\b/i.test(mid)) return `This assignment asks you to argue ${mid}.`;
  if (/^(how|why|what|which|who|when|where)\b/i.test(mid)) return `This assignment asks you to explain ${mid}.`;
  if (/^(should|do|does|did|is|are|can|could|would|will|has|have)\b/i.test(mid)) return "This is the question your paper answers. We'll work through it one section at a time.";
  return `This assignment teaches ${mid}.`;
}

/**
 * A lesson statement read off the sheet by the rule fallback can be the course
 * header ("ENG 101: College Composition … Instructor: Prof. …"), not a lesson.
 */
export function lessonStatementUsable(statement: string | null | undefined): boolean {
  const s = (statement ?? "").trim();
  if (!s || s.length > 160 || /…$/.test(s)) return false;
  if (/the assigned concept/i.test(s)) return false;
  if (/\b(instructor|due(?: date)?|length|citation style|word count|points?)\s*:/i.test(s)) return false;
  if (/\bdepartment of\b|\b(fall|spring|summer|winter) 20\d\d\b|\s·\s/i.test(s)) return false;
  return true;
}

/** A paper title, not a topic ("BUS 210 Leadership essay for Prof"): never "How X shows up…" (QA 6:03 AM). */
export function isTitleLike(subject: string): boolean {
  return /\b[A-Z]{2,5}\s?-?\d{2,4}[A-Z]?\b|\b(essay|paper|assignment|project|report|homework|module|worksheet)\b(?!\s+(?:about|on)\b)|\bfor (?:prof|professor|dr|mr|mrs|ms)\b\.?/i.test(subject) && !isQuestionTopic(subject) && !isClauseTopic(subject);
}

export function stageLessonHeader(subject: string, lessonStatement: string): string {
  if (subject && isTitleLike(subject)) return lessonStatementUsable(lessonStatement) ? lessonStatement : "What this assignment is asking you to learn";
  if (subject && subject !== "your topic" && !/the assigned concept/i.test(subject)) {
    // The student's confirmed question is the best heading there is.
    if (isQuestionTopic(subject) || isClauseTopic(subject)) return asHeading(subject);
    if (lessonStatementUsable(lessonStatement)) return lessonStatement;
    return `How ${subject} shows up in the examples you choose`;
  }
  if (lessonStatementUsable(lessonStatement)) return lessonStatement;
  return "What this assignment is asking you to learn";
}

export function topicLabel(concept: string | null, assignmentText: string): string | null {
  const cleaned = concept?.trim() ?? "";
  if (cleaned && cleaned.toLowerCase() !== "the concept") return clipWords(cleaned, 80);
  const sentence = assignmentText
    .split(/[.!?\n]/)
    .map((part) => part.trim())
    .find((part) => part.split(/\s+/).filter(Boolean).length >= 4);
  return sentence ? clipWords(sentence, 90) : null;
}

export function exampleLeadBatch(input: Parameters<typeof exampleLeadBatchRaw>[0]): ReturnType<typeof exampleLeadBatchRaw> {
  const out = exampleLeadBatchRaw(input);
  // Quote punctuation, straight or curly: “…morning?”, never “…”? or ?”? (QA 2:08 #7a).
  const tidy = (c: LeadCandidate): LeadCandidate => ({ ...c, name: tidyQuotePunct(c.name), whyFits: tidyQuotePunct(c.whyFits) });
  return { ...out, candidates: out.candidates.map(tidy), wildcard: out.wildcard ? tidy(out.wildcard) : null };
}

function exampleLeadBatchRaw(input: {
  concept: string | null;
  assignmentText: string;
  studentIdea: string;
  rubricRef: string;
  /** Section-specific titles (QA 10:38 #7): built from the section and the student's note. */
  section?: { key: string; title: string } | null;
  /** The model's natural library query for this section (QA 2:31 #3c); keywords are the fallback. */
  searchTerm?: string | null;
  /** Stored pages and uploads. Real titles and summaries only. */
  materials?: { title: string; points: string[]; url?: string | null; fromStudent?: boolean }[];
}): {
  personalized: boolean;
  candidates: LeadCandidate[];
  wildcard: LeadCandidate | null;
} {
  const topic = topicLabel(input.concept, input.assignmentText);
  const idea = keptIdeas([input.studentIdea])[0] ?? "";
  const rawSubject = topic || (idea.split(/\s+/).length >= 4 ? clipWords(idea, 80) : "");
  if (!rawSubject) {
    return { personalized: false, candidates: [], wildcard: null };
  }
  const subject = topicRef(rawSubject);
  const question = isQuestionTopic(rawSubject);
  const search = topicSearchTerms(rawSubject) || subject;

  const ref = input.rubricRef;
  const real = realSourceLeads(input.materials ?? [], ref, input.section?.title ?? "");
  if (!rawSubject && real.length === 0) {
    return { personalized: false, candidates: [], wildcard: null };
  }
  return { personalized: true, candidates: real, wildcard: null };
}

function realSourceLeads(
  materials: { title: string; points: string[]; url?: string | null; fromStudent?: boolean }[],
  ref: string,
  sectionTitle: string,
): LeadCandidate[] {
  const sectionWords = new Set(sectionTitle.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
  const rows = materials.flatMap((item) => {
    const title = item.title.replace(/\s+/g, " ").trim();
    const summary = item.points.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean).join(" ");
    if (!title || summary.length < 20 || /\?\s*$/.test(title)) return [];
    if (isOwnIdeaLead(title, [])) return [];
    const url = item.url?.trim() || "";
    const place = item.fromStudent ? "student" : url ? sourcePlace(url) : "skip";
    if (place === "skip") return [];
    if (!item.fromStudent && !/^https?:\/\//i.test(url)) return [];
    const overlap = title.toLowerCase().split(/\W+/).some((w) => sectionWords.has(w)) ? 1 : 0;
    return [{ title, summary, url, place, overlap }];
  });
  rows.sort((a, b) => sourcePlaceRank(b.place) - sourcePlaceRank(a.place) || b.overlap - a.overlap);
  return fillSourceTiers(rows).map((row) => {
    const label = row.place === "student" ? "From your materials." : row.place === "scholarly" ? "Scholarly page." : "Open web.";
    return {
      name: row.title,
      rubricMatch: row.place === "student" ? 1 : row.place === "scholarly" ? 0.8 : 0.4,
      rubricRef: ref,
      lessonLink: label.replace(/\.$/, ""),
      whyFits: `${label} ${row.summary}${row.url ? ` ${row.url}` : ""}`,
      materialGrounded: row.place === "student" ? 1 : 0.3,
      documentation: 1,
      verification: row.url ? 1 : 0.6,
      sourcePlace: row.place,
    };
  });
}

/** Three safe leads. A lower tier is used only when the tiers above cannot fill that many. */
export function fillSourceTiers<T extends { place: "student" | "scholarly" | "web" }>(rows: T[], target = 3): T[] {
  const picked: T[] = [];
  for (const place of ["student", "scholarly", "web"] as const) {
    if (picked.length >= target) break;
    const tier = rows.filter((row) => row.place === place);
    picked.push(...tier.slice(0, target - picked.length));
  }
  return picked;
}

export function leadTierLabel(place: "student" | "scholarly" | "web"): string {
  if (place === "student") return "Your materials";
  if (place === "scholarly") return "Scholarly";
  return "Open web";
}

const NOTE_LEAD_IN = /^(i think( that)?|i believe( that)?|my point is( that)?|in my opinion,?|i feel( like)?|honestly,?|so,?|basically,?)\s+/i;

/** The student's note as a short focus: “Social Security made the federal government…”. */
export function noteFocus(idea: string, words = 24): string {
  const t = idea.replace(/\s+/g, " ").trim().replace(NOTE_LEAD_IN, "").replace(NOTE_LEAD_IN, "");
  if (!t) return "";
  // The whole first sentence, with the student's own end mark (QA 2:31 #3b):
  // never cut at a comma mid-thought.
  const sentence = (t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t).trim();
  const parts = sentence.split(" ");
  if (parts.length <= words) return sentence;
  return `${parts.slice(0, words - 4).join(" ").replace(/[,;:]+$/, "")}…`;
}

function sectionRole(section: { key: string; title: string }): "intro" | "body" | "conclusion" | "other" {
  const t = `${section.key} ${section.title}`.toLowerCase();
  if (/intro/.test(t)) return "intro";
  if (/conclu/.test(t)) return "conclusion";
  if (/body|main|example|evidence|point|argument|analysis/.test(t)) return "body";
  return "other";
}

function sectionLeadBatch(ctx: {
  section: { key: string; title: string };
  subject: string;
  question: boolean;
  search: string;
  idea: string;
  ref: string;
  searchTerm?: string | null;
}): { personalized: true; candidates: LeadCandidate[]; wildcard: LeadCandidate } {
  const { section, subject, question, idea, ref } = ctx;
  const part = section.title.toLowerCase();
  const role = sectionRole(section);
  // Their sentence is never the lead name (QA #118). Leads are things to look up.
  const about = question ? "your question" : subject;
  const youWrote = (ask: string) => ask;
  // Keywords only: never the student's raw sentence in a search box.
  const topicTerm = searchPhrase(ctx.search);
  const extra = idea ? noteKeywords(idea, topicTerm) : [];
  const term = ctx.searchTerm?.trim() || cleanSearchTerm([topicTerm, ...extra].filter(Boolean).join(" "), ctx.search);
  const first =
    role === "intro"
      ? youWrote(`What background should your introduction set up before ${about}?`)
      : role === "conclusion"
        ? youWrote(`What bigger stakes could your conclusion draw from ${about}?`)
        : role === "body"
          ? youWrote(`What evidence would back up ${about} in your ${part}?`)
          : youWrote(`What should your ${part} look up first about ${about}?`);
  const second =
    role === "intro"
      ? `What fact or moment could open your introduction on ${question ? "your question" : subject}?`
      : role === "conclusion"
        ? `What recent report shows why ${question ? "your question" : subject} still matters?`
        : `What real case could show ${about} in action?`;
  // Each section gets its own third direction (not one shared template).
  const third =
    role === "intro"
      ? idea
        ? `What would surprise a reader about ${about}?`
        : "What would surprise a reader who has never thought about this?"
      : role === "conclusion"
        ? idea
          ? `Who should act on ${about}, and what source backs that up?`
          : "Who should act on your answer, and what source backs that up?"
        : idea
          ? `Which part of ${about} still needs a source you can open?`
          : `What would a reader expect your ${part} to verify?`;
  return {
    personalized: true,
    candidates: [
      {
        name: first,
        rubricMatch: 0.9,
        rubricRef: ref,
        lessonLink: `For your ${part}`,
        // QA 10:21: an introduction sets up background, so it never sends them to a journal
        // database; it starts from their own readings and one checkable fact.
        whyFits:
          role === "intro"
            ? `Start with your own readings: what do they say that sets up ${about}? Then find one fact about “${term}” in a source you can open, like a news report or the organization's own announcement, and check the author and date yourself. This is a question to pursue, not a sentence to paste.`
            : `Try searching ${searchWhere(term).replace(/^JSTOR, Google Scholar,/, "JSTOR")} for “${term}”, then narrow it with a word or two of your own. This is a question to pursue, not a sentence to paste.`,
      },
      {
        name: second,
        rubricMatch: 0.78,
        rubricRef: ref,
        lessonLink: `Shows your ${part} in a real case`,
        whyFits: "Look for a report, study or news story you can open. Check the author and the date yourself before you rely on it.",
      },
      {
        name: third,
        rubricMatch: idea ? 0.7 : 0.66,
        rubricRef: ref,
        lessonLink: `Fits your ${part}`,
        whyFits: idea
          ? "Find one source that speaks to the claim you are least sure about, then explain that connection in your own words."
          : `Something this assignment would recognize as about ${subject}. Verify it before you cite it.`,
        ...(idea ? { studentNamed: true } : {}),
      },
    ],
    wildcard: {
      name: `Outside this class: where else ${idea ? `the idea in your ${part}` : question ? "a question like yours" : subject} comes up`,
      rubricMatch: 0.22,
      rubricRef: ref,
      lessonLink: `Same pattern as your ${part}`,
      whyFits: "A stretch. The directions above stay closer to the assignment.",
      isWildcard: true,
      wildcardWhy: `Same pattern as your ${part}, in a field this assignment does not name.`,
      familyFriendly: true,
      controversyNote: null,
    },
  };
}

export function leadCopyIsTemplate(name: string): boolean {
  return GENERIC_TITLES.includes(name.trim().toLowerCase());
}

/** Words that make a note personal or chatty, not searchable. */
const NOTE_STOP = new Set([
  "i", "im", "i'm", "me", "my", "mine", "we", "our", "us", "you", "your", "he", "she", "his", "her", "him", "is", "are", "was", "were", "am",
  "so", "because", "but", "if", "then", "think", "feel", "believe", "know", "want", "guess", "should", "would", "could", "can", "will",
  "let", "make", "makes", "get", "gets", "go", "goes", "move", "every", "all", "always", "never", "just", "very", "really", "also",
  "sister", "brother", "mom", "mother", "dad", "father", "friend", "friends", "cousin", "family", "parents", "little", "older", "own",
  "honestly", "thing", "things", "something", "lot", "kind", "way", "point", "idea", "section", "paper",
]);

/** Up to three keywords from a note that the topic search doesn't already have. */
export function noteKeywords(idea: string, topicTerm = "", max = 3): string[] {
  const have = new Set(topicTerm.toLowerCase().split(/\s+/).map((w) => w.replace(/s$/, "")));
  const out: string[] = [];
  for (const raw of idea.toLowerCase().replace(/[^a-z'\s-]/g, " ").split(/\s+/)) {
    const w = raw.replace(/^'+|'+$/g, "");
    if (w.length < 4 || NOTE_STOP.has(w) || SEARCH_STOP.has(w) || have.has(w.replace(/s$/, "")) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

const TAIL_FILLER = new Set(["about", "part", "parts", "best", "worst", "first", "last", "teen", "teens", "student", "students", "people", "ever", "greatest", "day", "days"]);

// Words that make a search term read like a sentence fragment.
const FRAGMENT_STOP = new Set([
  "should", "would", "could", "can", "will", "shall", "may", "might", "must", "do", "does", "did", "is", "are", "was", "were", "be", "been",
  "has", "have", "had", "not", "no", "so", "because", "but", "if", "then", "when", "while", "which", "who", "what", "why", "how", "whether",
  "about", "part", "best", "ever", "greatest", "improve", "improves", "help", "helps", "helping", "need", "needs", "show", "shows", "learn", "means", "mean", "give", "gives", "take", "takes",
  "keep", "keeps", "let", "lets", "make", "makes", "get", "gets", "think", "feel", "want", "would", "us", "we", "our", "my", "i",
]);

/**
 * A library search term: 2-6 meaningful words, never a slice of the
 * student's sentence or a fragment like "should start later times improve"
 * (QA 2:08 #7c). Falls back to the topic's own words.
 */
export function cleanSearchTerm(term: string, fallback = ""): string {
  const pick = (text: string) => {
    const out: string[] = [];
    for (const raw of text.toLowerCase().replace(/[“”"?.!,;:()]/g, " ").split(/\s+/)) {
      const w = raw.replace(/^['-]+|['-]+$/g, "");
      if (!w || w.length < 3 && !/^\d/.test(w)) continue;
      if (SEARCH_STOP.has(w) || FRAGMENT_STOP.has(w) || /ly$/.test(w) || out.includes(w)) continue;
      out.push(w);
      if (out.length >= 6) break;
    }
    return out;
  };
  // No filler tails ("…about sleep", "…best part", "…times teen").
  const trimTail = (list: string[]) => {
    const out = list.slice(0, 6);
    while (out.length > 2 && TAIL_FILLER.has(out[out.length - 1]!)) out.pop();
    return out;
  };
  let words = trimTail(pick(term));
  if (words.length < 2) words = trimTail(pick(`${term} ${fallback}`));
  return words.join(" ");
}

const SEARCH_STOP = new Set(["a", "an", "the", "of", "in", "on", "at", "to", "for", "and", "or", "be", "it", "its", "their", "they", "them", "this", "that", "with", "by", "from", "as", "into", "more", "most", "than", "really", "actually"]);

/** "high schools start later in the morning" → "high schools, start later, morning" (whole words, no grammar to break). */
export function searchKeywords(phrase: string): string {
  const groups: string[] = [];
  let current: string[] = [];
  for (const word of phrase.replace(/[“”"?.!,;:]/g, " ").split(/\s+/).filter(Boolean)) {
    if (SEARCH_STOP.has(word.toLowerCase())) {
      if (current.length) groups.push(current.join(" "));
      current = [];
    } else current.push(word);
  }
  if (current.length) groups.push(current.join(" "));
  return groups.slice(0, 4).join(", ") || phrase;
}

/** The longest run of content words, as a search term: "high schools start later in the morning" → "high schools start later". */
export function searchPhrase(phrase: string): string {
  const groups = searchKeywords(phrase).split(", ").filter(Boolean);
  if (!groups.length) return phrase;
  return groups.reduce((best, g) => (g.split(" ").length > best.split(" ").length ? g : best), groups[0]!);
}
