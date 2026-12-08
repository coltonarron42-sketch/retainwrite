import { COACHING_PASTE_SAVE_ERROR } from "@/lib/papers/coaching-draft-save-block";
import type { ResumePointer } from "@/lib/papers/resume";
import { markSignedOut, signedOut } from "@/lib/session/signedOut";

export type PersistFieldResult = { ok: true } | { ok: false; error?: string };

/** Wait for the server before the UI moves on. False means do not advance. */
export async function persistField(
  paperId: string,
  input: {
    fieldKey: string;
    text: string;
    submitted?: boolean;
    resume?: ResumePointer;
    session?: unknown;
    sentenceCommit?: SentenceCommitPayload;
  },
): Promise<boolean> {
  const result = await persistFieldResult(paperId, input);
  return result.ok;
}

export type SentenceCommitPayload = { text: string; sourceIdeaIds?: string[] };

export async function persistFieldResult(
  paperId: string,
  input: {
    fieldKey: string;
    text: string;
    submitted?: boolean;
    resume?: ResumePointer;
    session?: unknown;
    sentenceCommit?: SentenceCommitPayload;
  },
): Promise<PersistFieldResult> {
  if (signedOut()) return { ok: false };
  try {
    const res = await fetch(`/api/papers/${paperId}/autosave`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input.resume ? { ...input, resume: { ...input.resume, at: input.resume.at ?? Date.now() } } : input),
      keepalive: true,
    });
    // Session gone: stop every later autosave instead of repeating the 401.
    if (res.status === 401) markSignedOut();
    if (!res.ok) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      const error = payload?.error?.trim() || undefined;
      return { ok: false, error };
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function isCoachingPastePersistError(error: string | undefined): boolean {
  return error === COACHING_PASTE_SAVE_ERROR;
}
