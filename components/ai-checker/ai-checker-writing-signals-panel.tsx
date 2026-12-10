"use client";

import { useMemo } from "react";
import { SentenceLengthChart } from "@/components/ai-checker/sentence-length-chart";
import { computeWritingSignals } from "@/lib/ai-checker/writing-signals";

type Props = {
  draftText: string;
};

export function AiCheckerWritingSignalsPanel({ draftText }: Props) {
  const report = useMemo(() => computeWritingSignals(draftText), [draftText]);

  return (
    <section className="space-y-4 rounded-2xl border border-[#3a4458] bg-[#141a26] p-5" data-ai-checker-writing-signals>
      <div>
        <h4 className="font-display text-lg text-[#f0ebe3]">Writing signals</h4>
        <p className="mt-1 text-sm leading-relaxed text-[#9aa6ba]">
          Seven pattern-strength signals for your draft. These describe writing style, not who wrote it, and they are
          not proof of AI use.
        </p>
      </div>

      <SentenceLengthChart lengths={report.sentenceLengths} />

      <ul className="space-y-3">
        {report.signals.map((signal) => (
          <li
            key={signal.id}
            className="rounded-xl border border-[#2a3448] bg-[#101828] px-4 py-3"
            data-ai-checker-signal={signal.id}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-[#f0ebe3]">{signal.name}</p>
              <span className="text-sm font-semibold text-[#e9e4da]" data-ai-checker-signal-band={signal.band}>
                {signal.band === "na" || signal.band === "insufficient"
                  ? signal.bandLabel
                  : `${signal.scorePercent}% · ${signal.bandLabel}`}
              </span>
            </div>
            <p className="mt-1 text-xs leading-snug text-[#8f9aad]">{signal.description}</p>
            <p className="mt-2 text-sm text-[#b8c4d8]">{signal.detail}</p>
            {signal.band !== "na" && signal.band !== "insufficient" && signal.band !== "keep" ? (
              <p className="mt-2 text-sm text-[#c5cdd9]">
                <span className="font-semibold text-[#e9e4da]">Coach: </span>
                {signal.coachingQuestion}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs leading-relaxed text-[#8f9aad]">{report.disclaimer}</p>
    </section>
  );
}