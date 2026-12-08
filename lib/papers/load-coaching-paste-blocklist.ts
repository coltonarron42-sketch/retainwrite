import "server-only";

import {
  coachingPasteBlocklist,
  flowCheckExamplesFromAnalysis,
  pauGradeExamplesFromHistory,
} from "@/lib/papers/coaching-paste-blocklist";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";
import { readPauGradeHistory } from "@/lib/server/pau-grade/store";

export async function loadCoachingPasteBlocklist(paperId: string, userId: string): Promise<string[]> {
  const [history, analysis] = await Promise.all([
    readPauGradeHistory(paperId, userId),
    readFlowAnalysis(paperId, userId),
  ]);
  return coachingPasteBlocklist([pauGradeExamplesFromHistory(history), flowCheckExamplesFromAnalysis(analysis)]);
}