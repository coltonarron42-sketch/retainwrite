// SOP: coaching only, never generate submission text

import { z } from "zod";
import { andList, pickPhrase } from "@/lib/stage1/paper-context";
import { asQuestion, isQuestionTopic, topicMidSentence } from "@/lib/copy/topic-phrase";
import { wordCount } from "@/lib/utils";

export const teachCardSchema = z.object({
  concept: z.string().max(60),
  rubricRef: z.string(),
  affirm: z.string().max(100).nullable(),
  definition: z.string().max(240),
  qualities: z.array(z.string().max(70)).min(3).max(5),
  showsUpAs: z.array(z.string().max(90)).min(2).max(3),
  debate: z.string().max(110).nullable(),
  ask: z.string().max(140),
});

export type TeachCard = z.infer<typeof teachCardSchema>;

export const TEACH_FOOTER =
  "This is for learning. In your paper, define it in your own words and cite a real source.";

export const KNOW_THIS_ONE = "I know this one";
export const SOMETHING_ELSE = "Something else";

function fragmentIsSentence(text: string): boolean {
  const value = text.trim();
  if (/[.!?;]$/.test(value)) return true;
  return /\b(is|are|was|were|has|have|does|do|did)\b/i.test(value);
}

function namesAPerson(definition: string, concept: string): boolean {
  const conceptWords = new Set(concept.toLowerCase().split(/\s+/));
  const matches = definition.match(/\b[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}\b/g) ?? [];
  return matches.some((name) =>
    name
      .toLowerCase()
      .split(/\s+/)
      .some((part) => !conceptWords.has(part)),
  );
}

export function guardTeachCard(card: TeachCard): { ok: true } | { ok: false; reason: string } {
  const parsed = teachCardSchema.safeParse(card);
  if (!parsed.success) return { ok: false, reason: "schema" };
  if (wordCount(card.definition) > 35) {
    return { ok: false, reason: "definition over 35 words" };
  }
  if (card.affirm && wordCount(card.affirm) > 15) {
    return { ok: false, reason: "affirm over 15 words" };
  }
  if (!card.ask.trim().endsWith("?")) {
    return { ok: false, reason: "ask must be a question" };
  }
  if (/according to\b/i.test(card.definition) || /\(\d{4}\)/.test(card.definition)) {
    return { ok: false, reason: "definition cites a source" };
  }
  if (namesAPerson(card.definition, card.concept)) {
    return { ok: false, reason: "definition names a person" };
  }
  for (const item of [...card.qualities, ...card.showsUpAs]) {
    if (wordCount(item) > (card.qualities.includes(item) ? 10 : 12)) {
      return { ok: false, reason: "bullet is too long" };
    }
    if (fragmentIsSentence(item)) {
      return { ok: false, reason: "bullet is a sentence" };
    }
  }
  return { ok: true };
}

export function askForConcept(concept: string): string {
  if (isQuestionTopic(concept)) return `Which part of this question interests you most: “${asQuestion(concept)}”`;
  return `Which part of ${topicMidSentence(concept)} interests you most?`;
}

export function defaultTeachCard(concept: string, rubricRef: string): TeachCard {
  const card: TeachCard = {
    concept,
    rubricRef,
    affirm: null,
    definition:
      concept.toLowerCase() === "servant leadership"
        ? "A way of leading that puts other people's growth and needs ahead of the leader's status."
        : // QA 10:21: never the assignment's clause read back as the lesson.
          "The key idea this part of your paper has to show. Say what it means in your own words, then find one real moment that shows it.",
    qualities:
      concept.toLowerCase() === "servant leadership"
        ? [
            "Listening before deciding",
            "Putting the team's needs first",
            "Helping other people grow",
            "Stepping back from status",
          ]
        : [
            "A clear definition in your words",
            "A few visible qualities",
            "A moment where it shows up",
          ],
    showsUpAs:
      concept.toLowerCase() === "servant leadership"
        ? ["Choices that put people ahead of status", "Habits other people can point to"]
        : ["A moment from the assignment", "A choice you can point to"],
    debate: null,
    ask: concept.toLowerCase() === "servant leadership" ? askForConcept(concept) : "What's one real moment that shows your idea in action?",
  };
  return card;
}

/**
 * The quick lesson with real content (QA 11/23: the Body chip was an empty,
 * truncated template): the material's key point and the student's real options.
 */
export function contextTeachCard(
  b: { summary: { points: string[] } | null; options?: { question: string; options: { label: string; why: string }[] } | null; decision?: { pick: string; answer?: string } | null } | null,
  rubricRef: string,
): TeachCard | null {
  const opts = b?.options?.options ?? [];
  const point = (b?.summary?.points ?? []).find((p) => wordCount(p) <= 35) ?? null;
  // QA 9:37 AM: after a pick, the lesson is about THEIR pick (never "You picked their own."),
  // and the options are not offered again.
  // PC-30 QA: every style they picked ("servant and transformational leadership"), never just one.
  const picked = b?.decision ? pickPhrase(b.decision, opts) : null;
  const several = Boolean(picked && / and /.test(picked));
  if (b?.decision) {
    if (!picked) return null;
    return {
      concept: picked,
      rubricRef,
      affirm: null,
      definition: point ?? `${picked} ${several ? "are the ideas" : "is the idea"} this section has to show in action, with a real moment a reader can picture.`,
      qualities: ["What it means, in your words", "One moment that shows it", "Why it fits a team going through change"],
      showsUpAs: ["A decision you can point to", "What changed for the people involved"],
      debate: null,
      ask: `You picked ${picked}. Which moment shows it best?`,
    };
  }
  if (opts.length < 2) return null;
  const labels = opts.map((o) => o.label.replace(/[.!?]+$/, "").trim()).filter((l) => l && wordCount(l) <= 10);
  if (labels.length < 2) return null;
  return {
    concept: "your options",
    rubricRef,
    affirm: null,
    // Never the assignment's own question read back as the lesson (QA 8:31 AM).
    definition: point ?? "Each of these puts the weight somewhere different. Knowing what each one means helps you pick evidence that really fits.",
    qualities: labels.slice(0, 3),
    showsUpAs: opts.slice(0, 2).map((o) => o.why.replace(/[.!?]+$/, "")).filter((w) => w && wordCount(w) <= 12),
    debate: null,
    ask: "Which of these could you build this section around?",
  };
}

/**
 * A real concept lesson (QA 8:31 AM: the Body "Quick lesson" parroted the assignment).
 * General, well-established definitions of the style they picked; never what a chapter says.
 */
type StyleLesson = { when: RegExp; concept: string; definition: string; gist: string; qualities: string[]; showsUpAs: string[] };
const STYLE_LESSONS: StyleLesson[] = [
  {
    when: /\btransformational\b/i,
    concept: "transformational leadership",
    definition: "Leading by inspiring people with a shared vision, so they want the change and stretch past what they thought they could do.",
    gist: "inspires a shared vision so people want the change",
    qualities: ["A clear, shared vision", "Inspiring people to buy in", "Personal attention to each person", "Pushing people to think in new ways"],
    showsUpAs: ["A leader explaining why the change matters", "People taking ownership of the new direction"],
  },
  {
    when: /\bsituational\b/i,
    concept: "situational leadership",
    definition: "Leading by matching your style to how ready each person or team is: more direction when they're new, more freedom as they grow.",
    gist: "matches the style to how ready each person is",
    qualities: ["Reading the team's readiness", "Directing when skills are low", "Coaching and supporting in between", "Delegating once people are ready"],
    showsUpAs: ["Clear steps early in a change", "Handing off decisions as confidence grows"],
  },
  {
    when: /\bservant\b/i,
    concept: "servant leadership",
    definition: "A way of leading that puts other people's growth and needs ahead of the leader's status.",
    gist: "puts other people's growth and needs first",
    qualities: ["Listening before deciding", "Putting the team's needs first", "Helping other people grow", "Stepping back from status"],
    showsUpAs: ["Choices that put people ahead of status", "Habits other people can point to"],
  },
  {
    when: /\b(behavioral|task vs\.? relationship|team management|task|relationship)\b/i,
    concept: "task vs. relationship leadership",
    definition: "Looking at what leaders actually do: how much they push to get the task done versus how much they care for the people doing it.",
    gist: "balances getting the work done with care for the people doing it",
    qualities: ["Task focus: goals, roles, deadlines", "Relationship focus: trust and support", "Balancing both at once", "Team management: high on both"],
    showsUpAs: ["Clear goals set for the change", "Check-ins on how people are coping"],
  },
];

function firstIndex(text: string, re: RegExp): number {
  const m = re.exec(text);
  return m ? m.index : -1;
}

/** Every style named in their pick or answer, in the order they named them (answer first, not the STYLE_LESSONS table). */
function styleLessonsFor(pick: string, answer: string): StyleLesson[] {
  const said = `${pick} ${answer}`;
  const hits = STYLE_LESSONS.filter((x) => x.when.test(said));
  return hits.sort((a, b) => {
    const aAns = firstIndex(answer, a.when);
    const bAns = firstIndex(answer, b.when);
    if (aAns >= 0 && bAns >= 0) return aAns - bAns;
    if (aAns >= 0) return -1;
    if (bAns >= 0) return 1;
    return firstIndex(pick, a.when) - firstIndex(pick, b.when);
  });
}

function combinedDefinition(hits: StyleLesson[]): string {
  if (hits.length === 1) return hits[0]!.definition;
  const parts = hits.map((h, i) => {
    const name = i === 0 ? h.concept[0]!.toUpperCase() + h.concept.slice(1) : h.concept;
    return `${name} ${h.gist}`;
  });
  const text = parts.length === 2 ? `${parts[0]}; ${parts[1]}.` : `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}.`;
  if (wordCount(text) <= 35 && text.length <= 240) return text;
  return `${andList(hits.map((h) => h.concept))} are the ideas this section has to show in action, with a real moment a reader can picture.`;
}

function takeFromEach(hits: StyleLesson[], key: "qualities" | "showsUpAs", max: number, min: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    for (const item of h[key]) {
      const k = item.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(item);
      break;
    }
  }
  if (out.length < min) {
    for (const h of hits) {
      for (const item of h[key]) {
        const k = item.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(item);
        if (out.length >= min) break;
      }
      if (out.length >= min) break;
    }
  }
  return out.slice(0, max);
}

const STYLE_HEADS: { phrase: string; concept: string }[] = [
  ...STYLE_LESSONS.map((lesson) => ({ phrase: lesson.concept, concept: lesson.concept })),
  { phrase: "transformational", concept: "transformational leadership" },
  { phrase: "situational", concept: "situational leadership" },
  { phrase: "servant", concept: "servant leadership" },
].sort((a, b) => b.phrase.length - a.phrase.length);

/** A known style named in this text, or null. Full concept phrases win over the short heads. */
export function styleConceptFromText(text: string | null | undefined): string | null {
  const hay = String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!hay) return null;
  for (const head of STYLE_HEADS) {
    const phrase = head.phrase.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(?:^|[^a-z])${phrase}(?:[^a-z]|$)`, "i").test(hay)) return head.concept;
  }
  return null;
}

/**
 * The concept for one section: the Stage 1 pick, else the topic answer, else the section's own title or job.
 * Only a known style counts.
 */
export function resolveSectionConcept(input: {
  pick?: string | null;
  topic?: string | null;
  title?: string | null;
  job?: string | null;
}): string | null {
  return (
    styleConceptFromText(input.pick) ??
    styleConceptFromText(input.topic) ??
    styleConceptFromText([input.title, input.job].filter(Boolean).join(" "))
  );
}

/** Teach when the section resolves to a real style card. Otherwise the probe. */
export function openingForSection(input: {
  pick?: string | null;
  topic?: string | null;
  title?: string | null;
  job?: string | null;
  mode?: "lesson" | "memory" | null;
}): { concept: string | null; loopStep: "teach" | "probe" } {
  if (input.mode === "memory") return { concept: null, loopStep: "probe" };
  const named = resolveSectionConcept(input);
  if (!named) return { concept: null, loopStep: "probe" };
  const card = conceptTeachCard({ decision: { pick: named, answer: "" } }, "lesson_concept");
  if (!card) return { concept: null, loopStep: "probe" };
  return { concept: card.concept, loopStep: "teach" };
}

const EXPLICIT_TEACH = /\b(?:teach me|(?:can|could|would) you teach|explain\b[^?]{0,80}\bto me)\b/i;
const DEFINE_ASK = /^(?:please\s+)?(?:what(?:'s| is)|explain)(?:\s+(?:a|an|the))?\s+(.+?)\s*\?$/i;

/**
 * A request to be taught. A real note is not one.
 * A define-ask is "what is / what's / explain [a|an|the] X?" with X at most five words.
 * An explicit teach phrase ("teach me", "can you teach", "explain … to me") also counts.
 */
export function teachRequest(text: string): { concept: string | null } | null {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 240) return null;
  if (EXPLICIT_TEACH.test(t)) return { concept: styleConceptFromText(t) };
  const define = DEFINE_ASK.exec(t);
  if (!define) return null;
  const words = define[1].replace(/[.!?]+$/g, "").trim().split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 5) return null;
  return { concept: styleConceptFromText(t) };
}

/** A saved teach opening stays. A fresh section with a resolved style opens on the teach card. */
export function nextSectionOpening(section: {
  title: string;
  needs?: string | null;
  mode?: "lesson" | "memory";
  loopStep: string;
  concept: string | null;
  ideas?: string[] | null;
  status?: string;
  teachStatus?: string | null;
}, ctx: { pick?: string | null; topic?: string | null } = {}): { concept: string | null; loopStep: string } {
  const named = section.concept && !/\bassigned concept\b/i.test(section.concept) ? section.concept : null;
  if (section.loopStep === "teach" && named) return { concept: section.concept, loopStep: "teach" };
  const started = (section.ideas?.length ?? 0) > 0 || (section.status != null && section.status !== "open");
  const alreadyTaught = section.teachStatus === "explored" || section.teachStatus === "skipped_known" || section.teachStatus === "skipped";
  if (started || alreadyTaught || (section.loopStep !== "probe" && section.loopStep !== "teach")) {
    return { concept: section.concept, loopStep: section.loopStep };
  }
  const opening = openingForSection({
    pick: ctx.pick,
    topic: ctx.topic,
    title: section.title,
    job: section.needs,
    mode: section.mode,
  });
  if (opening.loopStep === "teach") return opening;
  return { concept: section.concept, loopStep: section.loopStep };
}

export function conceptTeachCard(
  b: { decision?: { pick: string; answer?: string } | null; leader?: { pick: string } | null } | null,
  rubricRef: string,
): TeachCard | null {
  const pick = b?.decision?.pick ?? "";
  const answer = b?.decision?.answer ?? "";
  const hits = styleLessonsFor(pick, answer);
  if (!hits.length) return null;
  const who = b?.leader?.pick && b.leader.pick !== "their own" ? b.leader.pick : "your leader";
  const picked = b?.decision ? pickPhrase(b.decision) : null;
  const several = hits.length >= 2;
  // PC-30 follow-up: every style they chose, never just the first match in STYLE_LESSONS.
  const concept = several
    ? (picked && / and /.test(picked) && picked.length <= 60 ? picked : andList(hits.map((h) => h.concept)))
    : hits[0]!.concept;
  const conceptSafe = concept.length <= 60 ? concept : "the styles you picked";
  const card: TeachCard = {
    concept: conceptSafe,
    rubricRef,
    affirm: null,
    definition: combinedDefinition(hits),
    qualities: several ? takeFromEach(hits, "qualities", 5, 3) : hits[0]!.qualities,
    showsUpAs: several ? takeFromEach(hits, "showsUpAs", 3, 2) : hits[0]!.showsUpAs,
    debate: null,
    ask: `Which of these did ${who} actually do, and when?`,
  };
  return guardTeachCard(card).ok ? card : null;
}

const VAGUE_CONCEPT =
  /\b(servant leadership|leadership styles?|transformational leadership|theme|theory|framework)\b/i;

export type TeachThenAsk =
  | { kind: "teach_then_ask"; card: TeachCard }
  | { kind: "thin_probe"; prompt: string };

export function teachThenAsk(answer: string, rubricRef = "lesson_concept"): TeachThenAsk {
  const text = answer.trim();
  const conceptMatch = text.match(VAGUE_CONCEPT);
  if (!conceptMatch) {
    return {
      kind: "thin_probe",
      prompt: "What's one concrete moment you could use here?",
    };
  }
  const phrase = conceptMatch[1]!.toLowerCase();
  const concept = phrase.startsWith("servant")
    ? "servant leadership"
    : phrase.includes("style")
      ? "leadership styles"
      : phrase;
  const base = defaultTeachCard(concept, rubricRef);
  const card: TeachCard = {
    ...base,
    affirm: "Servant leadership is a strong pick for this paper.".includes(concept)
      ? null
      : null,
  };
  if (concept === "servant leadership") {
    card.affirm = "Servant leadership is a strong pick for this paper.";
  } else {
    card.affirm = `${concept} is a strong pick for this paper.`;
  }
  const guard = guardTeachCard(card);
  if (!guard.ok) {
    return { kind: "thin_probe", prompt: "What's one concrete moment you could use here?" };
  }
  return { kind: "teach_then_ask", card };
}

export type LoopStep =
  | "teach"
  | "probe"
  | "search"
  | "summarize"
  | "select"
  | "confirm"
  | "logic_check"
  | "confirmed";

export const LOOP_STEP_ORDER: LoopStep[] = [
  "teach",
  "probe",
  "search",
  "summarize",
  "select",
  "confirm",
  "logic_check",
  "confirmed",
];

export type TeachStatus =
  | "explored"
  | "skipped_known"
  | "skipped"
  | "not_applicable"
  | "mirrored";

const TEACH_DONE = new Set<TeachStatus>([
  "explored",
  "skipped_known",
  "skipped",
  "not_applicable",
  "mirrored",
]);

export function teachIsDone(status: TeachStatus | null): boolean {
  return status != null && TEACH_DONE.has(status);
}

/** TEACH never blocks: skip and "I know this one" always open PROBE. */
export function exitTeach(status: TeachStatus): { teachStatus: TeachStatus; blocks: false } {
  return { teachStatus: status, blocks: false };
}
