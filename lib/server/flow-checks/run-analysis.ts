import "server-only";

import { MODEL_FAST, grokChatJson } from "@/lib/ai/grok";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import { normalizeFlowFlags } from "@/lib/flow-checks/flag-sanitize";
import { dedupeFlowFlags, orderFlowFlags } from "@/lib/flow-checks/progress";
import { reasonForFlagType } from "@/lib/flow-checks/reasons";
import type { FlowAnalysis, FlowFlag, FlowFlagType, LocatedSentence } from "@/lib/flow-checks/types";

const FLAG_TYPES: FlowFlagType[] = [
  "transition",
  "thesis_support",
  "repeated_idea",
  "choppy_order",
  "logic_fit",
  "intro_conclusion",
];

export async function analyzeWithModel(input: {
  sentences: LocatedSentence[];
  thesis: string;
  timeoutMs?: number;
}): Promise<FlowFlag[] | null> {
  const corpus = input.sentences
    .map((row) => `[${row.sectionKey}#${row.sentenceIndex}] ${row.text}`)
    .join("\n");
  const res = await grokChatJson({
    model: MODEL_FAST,
    system: [
      "You review a student paper for flow only. Return flags, never replacement sentences.",
      "Flag types: transition, thesis_support, repeated_idea, choppy_order, logic_fit, intro_conclusion.",
      // #500: a sentence that drifts off the paragraph's point or argues against the thesis breaks the flow too.
      "thesis_support covers a sentence that does not support the thesis or argues against it; logic_fit covers a sentence that is off-topic for its paragraph or contradicts a nearby sentence.",
      "Each flag needs sectionKey and sentenceIndex copied exactly from that sentence's [sectionKey#sentenceIndex] label (sentenceIndex counts from 0 within its section), and a short reason that names what in that student's sentence causes the issue.",
    ].join(" "),
    user: `Thesis: ${input.thesis.slice(0, 400)}\n\nSentences:\n${corpus.slice(0, 6000)}`,
    reasoningEffort: "none",
    timeoutMs: input.timeoutMs ?? 8_000,
    jsonSchema: {
      name: "flow_flags",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["flags"],
        properties: {
          flags: {
            type: "array",
            maxItems: 24,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["type", "sectionKey", "sentenceIndex", "reason"],
              properties: {
                type: { type: "string", enum: FLAG_TYPES },
                sectionKey: { type: "string" },
                sentenceIndex: { type: "integer" },
                reason: { type: "string" },
                transitionHint: { type: "string" },
                conceptExample: { type: "string" },
              },
            },
          },
        },
      },
    },
  });
  if (!res.ok) return null;
  try {
    const parsed = JSON.parse(res.text) as { flags?: FlowFlag[] };
    const flags = (parsed.flags ?? []).filter(
      (flag) =>
        FLAG_TYPES.includes(flag.type) &&
        input.sentences.some((row) => row.sectionKey === flag.sectionKey && row.sentenceIndex === flag.sentenceIndex),
    );
    return flags.map((flag, index) => ({
      ...flag,
      id: `${flag.type}:${flag.sectionKey}:${flag.sentenceIndex}:${index}`,
      reason: flag.reason?.trim() || reasonForFlagType(flag.type),
    }));
  } catch {
    return null;
  }
}

/** Fast first paint for flow checks open (heuristic only). */
export function runFlowAnalysisHeuristic(input: {
  sentences: LocatedSentence[];
  thesis: string;
  sectionKinds: Record<string, string>;
}): FlowAnalysis {
  const raw = analyzeFlowHeuristic(input);
  const flags = normalizeFlowFlags(raw, input.sentences, input.sectionKinds, input.thesis);
  const ordered = dedupeFlowFlags(orderFlowFlags(flags, input.sentences), input.sentences);
  return { v: 1, flags: ordered, at: Date.now() };
}

export type RunFlowAnalysisOptions = {
  modelTimeoutMs?: number;
  /** Test hook: replace the model call. */
  analyzeWithModelFn?: typeof analyzeWithModel;
};

async function flagsForSentences(
  input: {
    sentences: LocatedSentence[];
    thesis: string;
    sectionKinds: Record<string, string>;
  },
  opts?: RunFlowAnalysisOptions,
): Promise<FlowFlag[]> {
  const analyzeFn = opts?.analyzeWithModelFn ?? analyzeWithModel;
  const modeled = await analyzeFn({
    sentences: input.sentences,
    thesis: input.thesis,
    timeoutMs: opts?.modelTimeoutMs,
  });
  const raw = modeled?.length ? modeled : analyzeFlowHeuristic(input);
  return normalizeFlowFlags(raw, input.sentences, input.sectionKinds, input.thesis);
}

export async function runFlowAnalysisForSections(
  input: {
    sentences: LocatedSentence[];
    thesis: string;
    sectionKinds: Record<string, string>;
  },
  sectionKeys: string[],
  opts?: RunFlowAnalysisOptions,
): Promise<FlowFlag[]> {
  const allow = new Set(sectionKeys);
  const subset = input.sentences.filter((row) => allow.has(row.sectionKey));
  if (!subset.length) return [];
  const flags = await flagsForSentences({ ...input, sentences: subset }, opts);
  return dedupeFlowFlags(orderFlowFlags(flags, input.sentences), input.sentences);
}

export async function runFlowAnalysis(
  input: {
    sentences: LocatedSentence[];
    thesis: string;
    sectionKinds: Record<string, string>;
  },
  opts?: RunFlowAnalysisOptions,
): Promise<FlowAnalysis> {
  const flags = await flagsForSentences(input, opts);
  const ordered = dedupeFlowFlags(orderFlowFlags(flags, input.sentences), input.sentences);
  return { v: 1, flags: ordered, at: Date.now() };
}