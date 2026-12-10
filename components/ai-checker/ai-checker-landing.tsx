"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { AI_CHECKER_RUBRIC_EMPTY_WARNING } from "@/lib/ai-checker/copy";
import { AI_CHECKER_FAQ } from "@/lib/ai-checker/faq";
import { extractDraftFile, extractRubricFile } from "@/lib/ai-checker/draft-extract";
import {
  AI_CHECKER_MAX_CHARS,
  AI_CHECKER_MAX_WORDS,
  AI_CHECKER_MIN_WORDS,
  aiCheckerLimitMessage,
  validateAiCheckerDraft,
} from "@/lib/ai-checker/limits";
import { AiCheckerGradeResult } from "@/components/ai-checker/ai-checker-grade-result";
import { AiCheckerHeaderNav } from "@/components/ai-checker/ai-checker-header-nav";
import {
  clearAiCheckerLastResult,
  readAiCheckerLastResult,
  writeAiCheckerLastResult,
} from "@/lib/ai-checker/last-result-session";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { wordCount } from "@/lib/utils";

type AiCheckerGradePayload = {
  ok?: boolean;
  snapshot?: PauGradeSnapshot;
  rubricGradeNotice?: string;
  pdfBase64?: string;
  docxBase64?: string;
  error?: string;
};

function downloadBase64File(base64: string, filename: string, mimeType: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

const SIGNALS = [
  "Sentence-length variance",
  "Burstiness",
  "Vocabulary vs. your own writing",
  "Tone consistency",
  "Topic sentences",
  "Personal specifics",
  "Stock phrases",
] as const;

export function AiCheckerLanding({ emailReportEnabled = false }: { emailReportEnabled?: boolean }) {
  const draftId = useId();
  const rubricId = useId();
  const [draft, setDraft] = useState("");
  const [rubric, setRubric] = useState("");
  const [googleUrl, setGoogleUrl] = useState("");
  const [draftError, setDraftError] = useState<string | null>(null);
  const [rubricError, setRubricError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [gradeResult, setGradeResult] = useState<AiCheckerGradePayload | null>(null);
  const [restoredFromSession, setRestoredFromSession] = useState(false);
  const [busy, setBusy] = useState<"file" | "google" | "submit" | null>(null);

  useEffect(() => {
    const saved = readAiCheckerLastResult();
    if (!saved) return;
    setDraft(saved.draftText);
    setRubric(saved.rubricText);
    setGradeResult({
      snapshot: saved.snapshot,
      rubricGradeNotice: saved.rubricGradeNotice,
      pdfBase64: saved.pdfBase64,
      docxBase64: saved.docxBase64,
    });
    setRestoredFromSession(true);
  }, []);

  const words = useMemo(() => wordCount(draft), [draft]);
  const chars = draft.length;

  const draftLimit = validateAiCheckerDraft(draft.trim() ? draft : "");
  const showDraftLimitMessage = draft.trim().length > 0 && !draftLimit.ok;

  const onDraftFile = useCallback(async (file: File | null) => {
    if (!file) return;
    setDraftError(null);
    setBusy("file");
    try {
      const text = await extractDraftFile(file);
      setDraft(text);
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : "We couldn't read that file.");
    } finally {
      setBusy(null);
    }
  }, []);

  const onRubricFile = useCallback(async (file: File | null) => {
    if (!file) return;
    setRubricError(null);
    setBusy("file");
    try {
      const text = await extractRubricFile(file);
      setRubric(text);
    } catch (error) {
      setRubricError(error instanceof Error ? error.message : "We couldn't read that rubric file.");
    } finally {
      setBusy(null);
    }
  }, []);

  const onGoogleDoc = useCallback(async () => {
    setDraftError(null);
    setBusy("google");
    try {
      const res = await fetch("/api/ai-checker/fetch-google-doc", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: googleUrl }),
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok || !data.text) {
        setDraftError(data.error ?? "We couldn't import that Google Doc.");
        return;
      }
      setDraft(data.text);
    } catch {
      setDraftError("We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }, [googleUrl]);

  const onSubmit = useCallback(async () => {
    setSubmitError(null);
    setDraftError(null);
    setRubricError(null);
    const draftCheck = validateAiCheckerDraft(draft);
    if (!draftCheck.ok) {
      setDraftError(aiCheckerLimitMessage(draftCheck.issue));
      return;
    }
    setBusy("submit");
    setGradeResult(null);
    try {
      const res = await fetch("/api/ai-checker/grade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ draftText: draft, rubricText: rubric }),
      });
      const data = (await res.json()) as AiCheckerGradePayload;
      if (!res.ok) {
        setSubmitError(data.error ?? "Something went wrong. Try again.");
        return;
      }
      if (data.snapshot && data.pdfBase64 && data.docxBase64) {
        setGradeResult(data);
        setRestoredFromSession(false);
        writeAiCheckerLastResult({
          draftText: draft,
          rubricText: rubric,
          snapshot: data.snapshot,
          rubricGradeNotice: data.rubricGradeNotice,
          pdfBase64: data.pdfBase64,
          docxBase64: data.docxBase64,
        });
      }
    } catch {
      setSubmitError("We couldn't reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }, [draft, rubric]);

  const rubricMissing = !rubric.trim();
  const canSubmit = busy === null && validateAiCheckerDraft(draft).ok;

  return (
    <div className="min-h-screen bg-[#0c1018] font-ds-sans text-[#e9e4da]" data-ai-checker-landing>
      <AiCheckerHeaderNav />

      <main className="mx-auto max-w-3xl px-5 pb-20 pt-10 md:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#8b9ab5]">Night Library</p>
        <h1 className="mt-4 font-display text-3xl leading-tight text-[#f4f0e8] md:text-[2.35rem]">
          AI Detector for Student Papers: Does It Sound Like You?
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-[#c5cdd9]">
          Paste your draft and see which parts read generic or machine-like, and why. Seven writing signals, quoted lines,
          and coaching questions so you can judge whether the draft sounds like you.
        </p>
        <p className="mt-3 text-sm text-[#9aa6ba]">
          Free. No account needed to check. No card required. Ratings measure writing patterns, not who wrote it. No tool
          can prove that.
        </p>
        <p className="mt-3 text-sm text-[#b8c4d8]">
          The process is built to be efficient: you bring the draft, we surface the patterns, and you revise in your own
          words until the paper is yours to defend.
        </p>

        <section className="mt-12 scroll-mt-8" id="check" aria-labelledby="submit-heading">
          <h2 id="submit-heading" className="font-display text-xl text-[#f0ebe3]">
            Check my draft
          </h2>
          <div className="mt-4 rounded-2xl border border-[#3a4458] bg-[#141a26] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.35)]">
            <label className="text-sm font-semibold text-[#e9e4da]" htmlFor={draftId}>
              Your draft
            </label>
            <p className="mt-1 text-xs text-[#8f9aad]">
              Paste, upload a .docx or PDF, or import a shared Google Doc link.
            </p>
            <textarea
              id={draftId}
              data-ai-checker-draft
              className="mt-3 min-h-44 w-full resize-y rounded-xl border border-[#3d465c] bg-[#0f141f] px-3 py-3 text-[15px] leading-relaxed text-[#f2eee6] placeholder:text-[#6d788e] focus:border-[#c9a227] focus:outline-none focus:ring-2 focus:ring-[#c9a227]/30"
              placeholder={`Paste your draft (${AI_CHECKER_MIN_WORDS.toLocaleString()} to ${AI_CHECKER_MAX_WORDS.toLocaleString()} words)`}
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setDraftError(null);
              }}
            />
            <p className="mt-2 text-xs text-[#9aa6ba]" data-ai-checker-counters>
              {words.toLocaleString()} words · {chars.toLocaleString()} / {AI_CHECKER_MAX_CHARS.toLocaleString()}{" "}
              characters
            </p>
            {showDraftLimitMessage && draftLimit.issue ? (
              <p
                className="mt-1 text-sm text-[#f0a89a]"
                role="alert"
                data-ai-checker-draft-limit={
                  draftLimit.issue === "too_short" ? "too-short" : draftLimit.issue
                }
              >
                {aiCheckerLimitMessage(draftLimit.issue)}
              </p>
            ) : null}
            {draftError ? (
              <p className="mt-2 text-sm text-[#f0a89a]" role="alert">
                {draftError}
              </p>
            ) : null}

            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className="flex cursor-pointer flex-col gap-1 text-sm font-semibold text-[#d5dce8]">
                Upload file
                <input
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="max-w-xs text-xs text-[#9aa6ba] file:mr-2 file:rounded-lg file:border-0 file:bg-[#2a3448] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#e9e4da]"
                  disabled={busy !== null}
                  onChange={(event) => void onDraftFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <p className="text-xs text-[#8f9aad]">We read the text, then discard the file.</p>
            </div>

            <div className="mt-4">
              <label className="text-sm font-semibold text-[#d5dce8]" htmlFor={`${draftId}-google`}>
                Google Docs link
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id={`${draftId}-google`}
                  type="url"
                  placeholder="https://docs.google.com/document/d/…"
                  className="min-w-0 flex-1 rounded-xl border border-[#3d465c] bg-[#0f141f] px-3 py-2 text-sm text-[#f2eee6] placeholder:text-[#6d788e] focus:border-[#c9a227] focus:outline-none focus:ring-2 focus:ring-[#c9a227]/30"
                  value={googleUrl}
                  onChange={(event) => setGoogleUrl(event.target.value)}
                  disabled={busy !== null}
                />
                <button
                  type="button"
                  className="rounded-xl border border-[#c9a227]/60 bg-[#2a2418] px-4 py-2 text-sm font-semibold text-[#f4e8c8] disabled:opacity-50"
                  disabled={busy !== null || !googleUrl.trim()}
                  onClick={() => void onGoogleDoc()}
                >
                  {busy === "google" ? "Importing…" : "Import doc"}
                </button>
              </div>
            </div>

            <div className="mt-8 border-t border-[#2f384c] pt-6">
              <label className="text-sm font-semibold text-[#e9e4da]" htmlFor={rubricId}>
                Assignment rubric or grading criteria <span className="text-[#9aa6ba]">(optional)</span>
              </label>
              <p className="mt-1 text-xs text-[#8f9aad]">Paste or upload how your professor will grade this paper.</p>
              <textarea
                id={rubricId}
                data-ai-checker-rubric
                className="mt-3 min-h-28 w-full resize-y rounded-xl border border-[#3d465c] bg-[#0f141f] px-3 py-3 text-[15px] leading-relaxed text-[#f2eee6] placeholder:text-[#6d788e] focus:border-[#c9a227] focus:outline-none focus:ring-2 focus:ring-[#c9a227]/30"
                value={rubric}
                onChange={(event) => {
                  setRubric(event.target.value);
                  setRubricError(null);
                }}
              />
              <label className="mt-3 flex cursor-pointer flex-col gap-1 text-sm font-semibold text-[#d5dce8]">
                Upload rubric (.docx, PDF, or .txt)
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="max-w-xs text-xs text-[#9aa6ba] file:mr-2 file:rounded-lg file:border-0 file:bg-[#2a3448] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#e9e4da]"
                  disabled={busy !== null}
                  onChange={(event) => void onRubricFile(event.target.files?.[0] ?? null)}
                />
              </label>
              {rubricError ? (
                <p className="mt-2 text-sm text-[#f0a89a]" role="alert">
                  {rubricError}
                </p>
              ) : null}
            </div>

            {rubricMissing ? (
              <div
                className="mt-6 rounded-2xl border-2 border-[#e8b84a]/70 bg-[#2a2418] px-4 py-4 text-base font-semibold leading-snug text-[#ffe9b8] shadow-[0_0_24px_rgba(232,184,74,0.15)]"
                data-ai-checker-rubric-warning
                role="status"
              >
                {AI_CHECKER_RUBRIC_EMPTY_WARNING}
              </div>
            ) : null}

            <button
              type="button"
              data-ai-checker-submit
              className="mt-6 w-full rounded-2xl bg-[#c9a227] px-4 py-3 text-base font-semibold text-[#1a1508] transition hover:bg-[#dbb23a] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              disabled={!canSubmit}
              onClick={() => void onSubmit()}
            >
              {busy === "submit" ? "Checking…" : "Check my draft"}
            </button>
            {submitError ? (
              <p className="mt-3 text-sm text-[#b8e6c8]" role="status">
                {submitError}
              </p>
            ) : null}

            {restoredFromSession && gradeResult?.snapshot ? (
              <div
                className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3d465c] bg-[#101828] px-4 py-3 text-sm text-[#c5cdd9]"
                data-ai-checker-restored-result
              >
                <span>We restored your last check from this tab.</span>
                <button
                  type="button"
                  className="rounded-lg border border-[#5a6478] px-3 py-1.5 text-xs font-semibold text-[#e9e4da] hover:bg-[#1a2234]"
                  data-ai-checker-clear-restored
                  onClick={() => {
                    clearAiCheckerLastResult();
                    setGradeResult(null);
                    setRestoredFromSession(false);
                  }}
                >
                  Clear saved result
                </button>
              </div>
            ) : null}

            {gradeResult?.snapshot && gradeResult.pdfBase64 && gradeResult.docxBase64 ? (
              <AiCheckerGradeResult
                draftText={draft}
                rubricText={rubric}
                snapshot={gradeResult.snapshot}
                rubricGradeNotice={gradeResult.rubricGradeNotice}
                pdfBase64={gradeResult.pdfBase64}
                docxBase64={gradeResult.docxBase64}
                emailReportEnabled={emailReportEnabled}
                onDownloadPdf={() =>
                  downloadBase64File(gradeResult.pdfBase64!, "pau-estimated-grade.pdf", "application/pdf")
                }
                onDownloadDocx={() =>
                  downloadBase64File(
                    gradeResult.docxBase64!,
                    "pau-estimated-grade.docx",
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                  )
                }
              />
            ) : null}
          </div>
        </section>

        <section className="mt-14">
          <h2 className="font-display text-xl text-[#f0ebe3]">What the checker looks at</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-[#c5cdd9]">
            {SIGNALS.map((signal) => (
              <li key={signal}>{signal}</li>
            ))}
          </ul>
        </section>

        <section className="mt-12">
          <h2 className="font-display text-xl text-[#f0ebe3]">What you get back</h2>
          <p className="mt-3 text-[#c5cdd9] leading-relaxed">
            A preview with your overall result and top signals, then coaching questions tied to quoted lines from your
            draft. Plenty of drafts come back reading fine, and we say so plainly.
          </p>
        </section>

        <section className="mt-12">
          <h2 className="font-display text-xl text-[#f0ebe3]">What no detector can tell you</h2>
          <p className="mt-3 text-[#c5cdd9] leading-relaxed">
            No tool, including this one or Turnitin or GPTZero, can prove whether AI wrote something. These results are
            style signals, not a verdict.
          </p>
        </section>

        <section className="mt-14">
          <h2 className="font-display text-xl text-[#f0ebe3]">Frequently asked questions</h2>
          <dl className="mt-6 space-y-6">
            {AI_CHECKER_FAQ.map((item) => (
              <div key={item.question}>
                <dt className="font-semibold text-[#f0ebe3]">{item.question}</dt>
                <dd className="mt-2 text-sm leading-relaxed text-[#b8c0d0]">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="mt-16 border-t border-[#2a3140] pt-8 text-xs leading-relaxed text-[#8f9aad]">
          No tool, including this one or Turnitin or GPTZero, can prove whether AI wrote something. These results are style
          signals, not a verdict. False positives are real, especially for ESL writers and very formal writers.
        </footer>
      </main>
    </div>
  );
}