import { unlimitedAccessActive } from "@/lib/papers/unlimited";

/** Columns for the balance My Papers and Billing both read. */
export const creditProfileColumns = "paper_credits, free_paper_used, unlimited_access, unlimited_until";

type CreditProfile = {
  paper_credits?: number | null;
  free_paper_used?: boolean | null;
  unlimited_access?: boolean | null;
  unlimited_until?: string | null;
} | null;

/**
 * The number both pages show. A balance of 0 is hidden when the account
 * already has open access, so the page does not say the student has none.
 * Returns null when that line should be omitted.
 */
export function visiblePaperCredits(profile: CreditProfile, now = Date.now()): number | null {
  const credits = Number(profile?.paper_credits ?? 0);
  if (unlimitedAccessActive(profile, now) && credits <= 0) return null;
  return credits;
}
