"use client";

import { RHYTHM_CHART_X_LABEL, RHYTHM_CHART_Y_LABEL } from "@/lib/ai-checker/rhythm-chart-labels";

type Props = {
  lengths: number[];
  maxBars?: number;
};

/** Simple draft-order sentence length bars (Concept B rhythm view). */
export function SentenceLengthChart({ lengths, maxBars = 48 }: Props) {
  if (!lengths.length) {
    return <p className="text-xs text-[#9aa6ba]">No sentences to chart yet.</p>;
  }
  const show = lengths.length > maxBars ? lengths.slice(0, maxBars) : lengths;
  const maxLen = Math.max(...show, 1);

  return (
    <div className="space-y-2" data-ai-checker-sentence-chart>
      {lengths.length > maxBars ? (
        <p className="text-xs text-[#9aa6ba]">Showing first {maxBars} of {lengths.length} sentences.</p>
      ) : null}
      <div>
        <p
          className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[#8f9aad]"
          data-ai-checker-chart-y-label
        >
          {RHYTHM_CHART_Y_LABEL}
        </p>
        <div
          className="flex h-24 items-end gap-0.5 overflow-x-auto rounded-lg border border-[#2a3448] bg-[#0f141f] px-2 py-2"
          role="img"
          aria-label={`${RHYTHM_CHART_Y_LABEL} by ${RHYTHM_CHART_X_LABEL}`}
        >
          {show.map((len, index) => (
            <div
              key={`${index}-${len}`}
              className="min-w-[4px] flex-1 rounded-t bg-[#c9a227]/85"
              style={{ height: `${Math.max(8, (len / maxLen) * 100)}%` }}
              title={`Sentence ${index + 1}: ${len} words`}
              data-ai-checker-sentence-bar={index}
            />
          ))}
        </div>
        <p className="mt-1 text-center text-[10px] text-[#8f9aad]" data-ai-checker-chart-x-label>
          {RHYTHM_CHART_X_LABEL}
        </p>
      </div>
    </div>
  );
}