"use client";

import { useCallback, useState } from "react";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";

type Props = {
  emailReportEnabled: boolean;
  draftText: string;
  snapshot: PauGradeSnapshot;
  pdfBase64: string;
  rubricGradeNotice?: string;
};

export function AiCheckerEmailReport({
  emailReportEnabled,
  draftText,
  snapshot,
  pdfBase64,
  rubricGradeNotice,
}: Props) {
  const [email, setEmail] = useState("");
  const [tipsOptIn, setTipsOptIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const emailTrimmed = email.trim();
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed);
  const sendLocked = sentTo !== null;

  const onSend = useCallback(async () => {
    setMessage(null);
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/ai-checker/email-report", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: emailTrimmed,
          marketingTipsOptIn: tipsOptIn,
          draftText,
          snapshot,
          pdfBase64,
          rubricGradeNotice,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error ?? "We couldn't send that email. Try again.");
        return;
      }
      setSentTo(emailTrimmed);
      setMessage(`Sent to ${emailTrimmed}`);
    } catch {
      setError("We couldn't reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }, [draftText, emailTrimmed, pdfBase64, rubricGradeNotice, snapshot, tipsOptIn]);

  if (!emailReportEnabled) return null;

  return (
    <span data-ai-checker-email-report-section className="block">
      <div className="mt-5 rounded-xl border border-[#2a3448] bg-[#0f141f] p-4" data-ai-checker-email-report>
        <label className="text-sm font-semibold text-[#e9e4da]" htmlFor="ai-checker-report-email">
          Email me this report
        </label>
        <p className="mt-1 text-xs text-[#8f9aad]">
          We send one copy with your PDF attached and do not save your draft on our servers.
        </p>
        <input
          id="ai-checker-report-email"
          type="email"
          autoComplete="email"
          className="mt-3 w-full rounded-xl border border-[#3d465c] bg-[#141a26] px-3 py-2 text-sm text-[#f2eee6] focus:border-[#c9a227] focus:outline-none focus:ring-2 focus:ring-[#c9a227]/30"
          placeholder="you@school.edu"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy || sendLocked}
        />
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-[#b8c4d8]">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={tipsOptIn}
            onChange={(event) => setTipsOptIn(event.target.checked)}
            disabled={busy || sendLocked}
            data-ai-checker-tips-opt-in
          />
          <span>
            Also send me occasional writing-coach tips (optional). Off by default — we do not add you to marketing
            without this box checked.
          </span>
        </label>
        <button
          type="button"
          className="mt-4 rounded-lg bg-[#2a3448] px-4 py-2 text-sm font-semibold text-[#e9e4da] hover:bg-[#364258] disabled:opacity-50"
          disabled={busy || !emailValid || sendLocked}
          onClick={() => void onSend()}
          data-ai-checker-email-send
        >
          {busy ? "Sending…" : sendLocked ? "Report sent" : "Send report"}
        </button>
        {!busy && !emailValid && !sendLocked ? (
          <p className="mt-2 text-xs text-[#8f9aad]" data-ai-checker-email-send-hint>
            Enter a valid email to send.
          </p>
        ) : null}
        {error ? (
          <p className="mt-2 text-sm text-[#f0a89a]" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="mt-2 text-sm text-[#b8e6c8]" role="status">
            {message}
          </p>
        ) : null}
      </div>
    </span>
  );
}