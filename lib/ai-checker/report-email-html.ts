import { AI_CHECKER_CLAIM_PATH } from "@/lib/ai-checker/copy";
import type { WritingSignalsReport } from "@/lib/ai-checker/writing-signals";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { SITE_URL } from "@/lib/config";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function chartSvg(lengths: number[], maxBars = 40): string {
  const slice = lengths.slice(0, maxBars);
  if (!slice.length) return "";
  const max = Math.max(...slice, 1);
  const w = 360;
  const h = 72;
  const barW = w / slice.length;
  const bars = slice
    .map((len, i) => {
      const bh = Math.max(4, (len / max) * (h - 8));
      const x = i * barW;
      const y = h - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(2, barW - 1).toFixed(1)}" height="${bh.toFixed(1)}" fill="#c9a227" rx="1"/>`;
    })
    .join("");
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Sentence lengths">${bars}</svg>`;
}

export function buildAiCheckerReportEmailHtml(input: {
  snapshot: PauGradeSnapshot;
  signals: WritingSignalsReport;
  rubricGradeNotice?: string;
}): string {
  const origin = SITE_URL.replace(/\/$/, "");
  const footerHref = `${origin}/signup?next=${encodeURIComponent(AI_CHECKER_CLAIM_PATH)}`;
  const signalRows = input.signals.signals
    .map((row) => {
      const score =
        row.band === "na" || row.band === "insufficient"
          ? row.bandLabel
          : `${row.scorePercent}% · ${row.bandLabel}`;
      return `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #2a3448;color:#f0ebe3;font-weight:600;">${escapeHtml(row.name)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #2a3448;color:#e9e4da;text-align:right;">${escapeHtml(score)}</td>
      </tr>
      <tr><td colspan="2" style="padding:0 0 12px;color:#b8c4d8;font-size:13px;line-height:1.45;">${escapeHtml(row.detail)}</td></tr>`;
    })
    .join("");

  const sectionRows = input.snapshot.sections
    .map(
      (row) =>
        `<li style="margin:0 0 8px;color:#c5cdd9;"><strong style="color:#f0ebe3;">${escapeHtml(row.title)} (${row.scorePercent}%)</strong> — ${escapeHtml(row.note)}</li>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;background:#0c1018;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#e9e4da;">
  <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#0c1018;padding:24px 12px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;background:#141a26;border:1px solid #3a4458;border-radius:16px;padding:28px 24px;">
        <tr><td>
          <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#8b9ab5;">Night Library</p>
          <h1 style="margin:0 0 12px;font-size:22px;color:#f4f0e8;">Your checker report</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#c5cdd9;">Professor Pau&apos;s estimated grade and writing-signal readout. Pattern strength only — not proof of who wrote your draft.</p>
          <p style="margin:0 0 8px;font-size:14px;color:#8fb89a;text-transform:uppercase;letter-spacing:0.08em;">Estimated grade</p>
          <p style="margin:0 0 4px;font-size:40px;font-weight:700;color:#f0ebe3;">${input.snapshot.totalPercent}%${input.snapshot.letterGrade ? ` · ${escapeHtml(input.snapshot.letterGrade)}` : ""}</p>
          ${input.rubricGradeNotice ? `<p style="margin:0 0 16px;font-size:13px;color:#e8c468;">${escapeHtml(input.rubricGradeNotice)}</p>` : ""}
          ${input.snapshot.reasoning ? `<p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#c5cdd9;">${escapeHtml(input.snapshot.reasoning)}</p>` : ""}
          <h2 style="margin:24px 0 8px;font-size:17px;color:#f0ebe3;">Writing signals</h2>
          <p style="margin:0 0 12px;font-size:13px;color:#9aa6ba;">Sentence rhythm (words per sentence, draft order):</p>
          ${chartSvg(input.signals.sentenceLengths)}
          <table width="100%" style="margin-top:16px;border-collapse:collapse;">${signalRows}</table>
          <h2 style="margin:24px 0 8px;font-size:17px;color:#f0ebe3;">Section notes</h2>
          <ul style="margin:0;padding-left:20px;">${sectionRows}</ul>
          <p style="margin:24px 0 0;font-size:12px;line-height:1.45;color:#8f9aad;">${escapeHtml(input.signals.disclaimer)}</p>
          <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #2a3448;font-size:15px;font-weight:600;color:#f4f0e8;">
            <a href="${footerHref}" style="color:#c9a227;text-decoration:none;">Want help making it better?</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}