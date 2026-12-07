import "server-only";

import { MODEL_FAST, grokChatJson } from "@/lib/ai/grok";
import { analyzeFlowHeuristic } from "@/lib/flow-checks/analyze-heuristic";
import { orderFlowFlags } from "@/lib/flow-checks/progress";
import { reasonForFlagType } from "@/lib/flow-checks/reasons";
import type { FlowAnalysis, FlowFlag, FlowFlagType, LocatedSentence } from "@/lib/flow-checks/types";

const FLAG_TYPES: FlowFlagType[] = [
  "transition",
  "thesis_support",
  "repeated_idea",
  "choppy_order",
  "logic_fit",
];

async function analyzeWithModel(input: {
  sentences: LocatedSentence[];
  thesis: string;
}): Promise<FlowFlag[] | null> {
  const corpus = input.sentences
    .map((row) => `[${row.sectionKey}#${row.sentenceIndex}] ${row.text}`)
    .join("\n");
  const res = await grokChatJson({
    model: MODEL_FAST,
    system: [
      "You review a student paper for flow only. Return flags, never replacement sentences.",
      "Flag types: transition, thesis_support, repeated_idea, choppy_order, logic_fit.",
      "Each flag needs sectionKey, sentenceIndex, short reason, optional transitionHint or conceptExample (coaching only, not pasteable prose).",
    ].join(" "),
    user: `Thesis: ${input.thesis.slice(0, 400)}\n\nSentences:\n${corpus.slice(0, 6000)}`,
    reasoningEffort: "none",
    timeoutMs: 12_000,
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

export async function runFlowAnalysis(input: {
  sentences: LocatedSentence[];
  thesis: string;
}): Promise<FlowAnalysis> {
  const modeled = await analyzeWithModel(input);
  const flags = modeled?.length ? modeled : analyzeFlowHeuristic(input);
  const ordered = orderFlowFlags(flags, input.sentences);
  return { v: 1, flags: ordered, at: Date.now() };
}