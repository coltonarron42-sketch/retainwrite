import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { AI_CHECKER_LAST_RESULT_STORAGE_KEY } from "@/lib/ai-checker/copy";

export type AiCheckerLastResult = {
  v: 1;
  draftText: string;
  rubricText: string;
  snapshot: PauGradeSnapshot;
  rubricGradeNotice?: string;
  pdfBase64: string;
  docxBase64: string;
};

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function writeAiCheckerLastResult(payload: Omit<AiCheckerLastResult, "v">): void {
  const record: AiCheckerLastResult = { v: 1, ...payload };
  storage()?.setItem(AI_CHECKER_LAST_RESULT_STORAGE_KEY, JSON.stringify(record));
}

export function readAiCheckerLastResult(): AiCheckerLastResult | null {
  const raw = storage()?.getItem(AI_CHECKER_LAST_RESULT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AiCheckerLastResult;
    if (parsed?.v !== 1 || !parsed.snapshot || !parsed.pdfBase64 || !parsed.docxBase64) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearAiCheckerLastResult(): void {
  storage()?.removeItem(AI_CHECKER_LAST_RESULT_STORAGE_KEY);
}