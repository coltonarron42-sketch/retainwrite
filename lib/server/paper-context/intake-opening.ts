/**
 * Generates Pau's tailored opening coaching turn right after intake parsing
 * (1 MODEL_FAST JSON call replacing the legacy readback call — zero extra calls).
 * Summarizes only stated assignment facts, announces the Skeleton is built,
 * weaves any AI policy notice naturally without blocking, invites correction,
 * and asks one genuine opening coaching question.
 * // SOP: coaching only, never generate submission text
 */

import { grokChatJson, hasGrokKey, MODEL_FAST } from "@/lib/ai/grok";
import { assertCoachingOnly } from "@/lib/ai/guard";
import { AI_POLICY_NOTICE, needsAiPolicyAck } from "@/lib/assignment/ai-policy-notice";
import { formatLengthLabel } from "@/lib/assignment/pages-to-words";
import { extractRequiredTitle, proposeProvisionalTitle } from "@/lib/assignment/paper-title";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { gateParas } from "@/lib/coach/prose-gate";
import { clipWords } from "@/lib/copy/clip";
import { cleanPoints, type ReadbackPlain } from "@/lib/stage1/paper-context";

export type IntakeOpeningResult = {
  openingMessage: string;
  provisionalTitle: string | null;
  readback: ReadbackPlain;
  usedFallback: boolean;
};

type OutlineSummaryItem = { id: string; title: string; role: string };

const OPENING_SYSTEM = `You are Pau, a warm, concise writing coach for students (some are minors). You coach; you never write any part of their paper.
Hard rules:
- Never suggest a thesis, position, topic sentence, or sentence to copy into the paper.
- Use ONLY facts explicitly stated in the assignment data provided. If a due date, length, citation style, or rubric is missing, leave it out — never invent it.
- Never mention numbered stages, confirmation buttons, or locking steps.
- Keep your reply conversational, natural, and under 160 words.
- In openingMessage:
  1. Briefly confirm what you understood (task/topic, plus length, citation style, instructor formatting rules, and due date only when present).
  2. Mention that you built an initial Skeleton outline they can view or edit anytime.
  3. Invite them to tell you if you misread anything, as a statement (never a question).
  4. End with ONE genuine, assignment-specific opening coaching question to kick off the conversation. It is the only question mark in the reply.`;

const CORRECTION_ASK = /\b(?:misread|miss(?:ed)?|wrong|right|correct|off|accurate)\b/i;

/** P1 #436 ride-along: the opening asks exactly one question (the last one). */
function keepOneQuestion(text: string): string {
  const qs = (text.match(/[^.!?\n]*\?/g) ?? []).map((q) => q.trim()).filter(Boolean);
  if (qs.length <= 1) return text;
  let out = text;
  let invited = /\bmisread\b/i.test(text.replace(/[^.!?\n]*\?/g, ""));
  for (const q of qs.slice(0, -1)) {
    const asCorrection = CORRECTION_ASK.test(q) && !invited;
    if (asCorrection) invited = true;
    out = out.replace(q, asCorrection ? "Let me know if I misread anything." : "");
  }
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function citationStyleLabel(req: AssignmentRequirements): string | null {
  const style = req.citationStyle.value;
  if (!style) return null;
  if (style === "other") return req.citationStyleOther?.trim() || null;
  return style;
}

function buildGroundedFacts(input: {
  requirements: AssignmentRequirements;
  rawText?: string | null;
  outlineSections: OutlineSummaryItem[];
}) {
  const req = input.requirements;
  const task =
    req.promptQuestion.value?.trim() ||
    req.topic.value?.trim() ||
    req.paperType.value?.trim() ||
    null;
  const topic = req.topic.value?.trim() || null;
  const promptQuestion = req.promptQuestion.value?.trim() || null;
  const paperType = req.paperType.value?.trim() || null;
  const course = req.course.value?.trim() || null;
  const length = formatLengthLabel(req.length.value);
  const citationStyle = citationStyleLabel(req);
  const formattingRules = (req.formattingRules.value ?? []).map((r) => r.trim()).filter(Boolean);
  const dueDate = req.dueDate.value?.trim() || null;
  const rubricNames = (req.rubricCriteria.value ?? [])
    .map((c) => c.name?.trim())
    .filter((n): n is string => Boolean(n));
  const requiredSources = req.requiredSources.value?.types?.trim() || null;
  const aiPolicyRestricted = needsAiPolicyAck(req, input.rawText ?? undefined);
  const requiredTitle = extractRequiredTitle(input.rawText);
  const sectionTitles = input.outlineSections.map((s) => s.title);

  return {
    task,
    topic,
    promptQuestion,
    paperType,
    course,
    length,
    citationStyle,
    formattingRules,
    dueDate,
    rubricNames,
    requiredSources,
    aiPolicyRestricted,
    requiredTitle,
    sectionTitles,
  };
}

function openingQuestionFor(facts: ReturnType<typeof buildGroundedFacts>): string {
  if (facts.promptQuestion) {
    const cleanPrompt = clipWords(facts.promptQuestion.replace(/\?+$/, ""), 110);
    return `Before we dig into research, what is your gut reaction or first angle on "${cleanPrompt}"?`;
  }
  if (facts.topic) {
    const cleanTopic = clipWords(facts.topic, 90);
    return `What part of ${cleanTopic} pulls your attention first, or what angle are you curious to explore?`;
  }
  return "What stands out to you most in this prompt so far, or where do you want to start?";
}

function buildDeterministicOpening(input: {
  requirements: AssignmentRequirements;
  rawText?: string | null;
  outlineSections: OutlineSummaryItem[];
}): IntakeOpeningResult {
  const facts = buildGroundedFacts(input);
  const provisionalTitle = proposeProvisionalTitle({
    sheetText: input.rawText,
    requirements: input.requirements,
  });

  const detailBits: string[] = [];
  if (facts.length) detailBits.push(facts.length);
  if (facts.citationStyle) {
    const rulesNote = facts.formattingRules.length
      ? ` (${facts.formattingRules.slice(0, 3).join(", ")})`
      : "";
    detailBits.push(`${facts.citationStyle}${rulesNote}`);
  } else if (facts.formattingRules.length) {
    detailBits.push(facts.formattingRules.slice(0, 3).join(", "));
  }
  if (facts.dueDate) detailBits.push(`due ${facts.dueDate}`);

  const courseLead = facts.course ? `for ${facts.course} ` : "";
  const subjectText = facts.promptQuestion
    ? clipWords(facts.promptQuestion, 150)
    : facts.topic
      ? `a ${facts.paperType || "paper"} on ${clipWords(facts.topic, 120)}`
      : `your ${facts.paperType || "assignment"}`;

  const summarySentence = detailBits.length
    ? `I read your assignment ${courseLead}— you're working on ${subjectText}, with ${detailBits.join(", ")}.`
    : `I read your assignment ${courseLead}— you're working on ${subjectText}.`;

  const skeletonNote = facts.sectionTitles.length
    ? `I built an initial Skeleton outline (${facts.sectionTitles.slice(0, 5).join(", ")}) that you can open or edit anytime. Let me know if I misread anything.`
    : "I built an initial Skeleton outline that you can open or edit anytime. Let me know if I misread anything.";

  const paragraphs = [summarySentence, skeletonNote];
  if (facts.aiPolicyRestricted) {
    paragraphs.push(AI_POLICY_NOTICE);
  }
  paragraphs.push(openingQuestionFor(facts));

  const openingMessage = keepOneQuestion(paragraphs.join("\n\n"));
  const mustInclude: string[] = [];
  if (facts.length) mustInclude.push(facts.length);
  if (facts.citationStyle) mustInclude.push(facts.citationStyle);
  if (facts.requiredSources) mustInclude.push(clipWords(facts.requiredSources, 90));

  const readback: ReadbackPlain = {
    ask: clipWords(facts.promptQuestion || facts.topic || "Write your paper based on the assignment.", 320),
    mustInclude: mustInclude.slice(0, 4),
    graded: facts.rubricNames.slice(0, 4),
    sections: facts.sectionTitles,
  };

  return {
    openingMessage,
    provisionalTitle,
    readback,
    usedFallback: true,
  };
}

function normalizeModelOpening(
  rawText: string,
  facts: ReturnType<typeof buildGroundedFacts>,
): string | null {
  const cleaned = rawText.replace(/\r\n/g, "\n").trim();
  if (cleaned.length < 30 || cleaned.length > 1600) return null;
  if (!assertCoachingOnly(cleaned).ok) return null;
  if (/\bstage\s*[1-6]\b/i.test(cleaned)) return null;

  const paras = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.length) return null;

  if (gateParas(paras, { afterWriteRequest: true }).blocked) return null;

  let out = paras.join("\n\n");
  if (!/\bskeleton\b/i.test(out)) {
    out = `${out}\n\nI also built your initial Skeleton outline so you can view or edit it anytime.`;
  }
  if (facts.aiPolicyRestricted && !/\b(?:teacher|restrict|ai policy|ai tools?)\b/i.test(out)) {
    out = `${out}\n\n${AI_POLICY_NOTICE}`;
  }
  if (!out.trim().endsWith("?")) {
    out = `${out}\n\n${openingQuestionFor(facts)}`;
  }
  out = keepOneQuestion(out);
  return assertCoachingOnly(out).ok ? out : null;
}

export async function generateIntakeOpening(input: {
  requirements: AssignmentRequirements;
  rawText?: string | null;
  outlineSections: OutlineSummaryItem[];
}): Promise<IntakeOpeningResult> {
  const fallback = buildDeterministicOpening(input);
  if (!hasGrokKey()) return fallback;

  const facts = buildGroundedFacts(input);
  const promptLines = [
    facts.course ? `Course: ${facts.course}` : null,
    facts.paperType ? `Paper type: ${facts.paperType}` : null,
    facts.topic ? `Topic: ${facts.topic}` : null,
    facts.promptQuestion ? `Prompt: ${facts.promptQuestion}` : null,
    facts.length ? `Length: ${facts.length}` : null,
    facts.citationStyle ? `Citation style: ${facts.citationStyle}` : null,
    facts.formattingRules.length
      ? `Instructor formatting rules: ${facts.formattingRules.join("; ")}`
      : null,
    facts.dueDate ? `Due date: ${facts.dueDate}` : null,
    facts.requiredSources ? `Required sources: ${facts.requiredSources}` : null,
    facts.rubricNames.length ? `Rubric criteria: ${facts.rubricNames.join("; ")}` : null,
    facts.sectionTitles.length ? `Skeleton sections built: ${facts.sectionTitles.join(", ")}` : null,
    facts.requiredTitle ? `Required title (use verbatim): ${facts.requiredTitle}` : null,
    facts.aiPolicyRestricted
      ? `AI policy heads-up (weave naturally, never block): ${AI_POLICY_NOTICE}`
      : null,
    input.rawText ? `Assignment excerpt:\n"""${clipWords(input.rawText, 3000)}"""` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await grokChatJson({
    model: MODEL_FAST,
    system: OPENING_SYSTEM,
    user: `${promptLines}\n\nReturn JSON with:
- "openingMessage": Pau's single continuous opening reply summarizing only stated facts, noting the Skeleton is built, inviting correction, and ending with ONE assignment-specific opening coaching question.
- "provisionalTitle": short 2-8 word provisional paper title (or the exact required title if one was stated).
- "ask": 1-2 plain sentences describing what the assignment asks (addressed to "you").
- "mustInclude": 2-4 short phrases from the sheet.
- "graded": 0-4 short grading phrases ONLY if stated on the sheet (otherwise []).`,
    jsonSchema: {
      name: "intake_opening",
      schema: {
        type: "object",
        properties: {
          openingMessage: { type: "string" },
          provisionalTitle: { type: "string" },
          ask: { type: "string" },
          mustInclude: { type: "array", items: { type: "string" } },
          graded: { type: "array", items: { type: "string" } },
        },
        required: ["openingMessage", "provisionalTitle", "ask", "mustInclude", "graded"],
        additionalProperties: false,
      },
    },
    timeoutMs: 10_000,
  });

  if (!res.ok) return fallback;

  try {
    const parsed = JSON.parse(res.text) as {
      openingMessage?: string;
      provisionalTitle?: string;
      ask?: string;
      mustInclude?: unknown;
      graded?: unknown;
    };
    const openingMessage = normalizeModelOpening(String(parsed.openingMessage ?? ""), facts);
    if (!openingMessage) return fallback;

    const provisionalTitle = proposeProvisionalTitle({
      sheetText: input.rawText,
      requirements: input.requirements,
      modelTitle: parsed.provisionalTitle,
    });
    const ask = clipWords(parsed.ask || fallback.readback.ask, 320);
    const mustInclude = cleanPoints(parsed.mustInclude, 4);
    const graded = facts.rubricNames.length
      ? cleanPoints([...facts.rubricNames, ...cleanPoints(parsed.graded, 4)], 4)
      : cleanPoints(parsed.graded, 4);

    return {
      openingMessage,
      provisionalTitle,
      readback: {
        ask: ask && assertCoachingOnly(ask).ok ? ask : fallback.readback.ask,
        mustInclude: mustInclude.length ? mustInclude : fallback.readback.mustInclude,
        graded,
        sections: facts.sectionTitles,
      },
      usedFallback: false,
    };
  } catch {
    return fallback;
  }
}
