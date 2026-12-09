// SOP: coaching only, never generate submission text

const EXACT_INTERSTITIAL = new RegExp(
  String.raw`^(?:Client Challenge|Attention Required|Access Denied|Security check)\.?$`,
  "i",
);

/** Bot walls and CDN interstitial `<title>` / og:title values — not scholarly article titles. */
export function isCitationInterstitialTitle(title: string | null | undefined): boolean {
  const t = title?.replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (EXACT_INTERSTITIAL.test(t)) return true;
  if (/^just a moment/i.test(t)) return true;
  if (/are you a robot/i.test(t)) return true;
  if (/verify you are human/i.test(t)) return true;
  return false;
}

export function scholarlyArticleTitleOrNull(title: string | null | undefined): string | null {
  const t = title?.replace(/\s+/g, " ").trim();
  if (!t || /^https?:\/\//i.test(t)) return null;
  if (isCitationInterstitialTitle(t)) return null;
  return t.slice(0, 240);
}