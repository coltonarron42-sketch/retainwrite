"use client";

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
      <p className="text-xs text-[#9aa6ba]">
        Sentence rhythm: bar height = words per sentence, left to right = draft order
        {lengths.length > maxBars ? ` (first ${maxBars} of ${lengths.length})` : ""}
      </p>
      <div
        className="flex h-24 items-end gap-0.5 overflow-x-auto rounded-lg border border-[#2a3448] bg-[#0f141f] px-2 py-2"
        role="img"
        aria-label="Bar chart of sentence lengths in draft order"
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
    </div>
  );
}