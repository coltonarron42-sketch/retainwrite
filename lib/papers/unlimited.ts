/**
 * Owner-only paper access. Active when unlimited_access is true and
 * unlimited_until is open (null) or still in the future.
 * Not read from a request body, query, or cookie.
 */
export function unlimitedAccessActive(
  profile: { unlimited_access?: boolean | null; unlimited_until?: string | null } | null | undefined,
  now = Date.now(),
): boolean {
  if (profile?.unlimited_access !== true) return false;
  const until = profile.unlimited_until;
  if (until == null || until === "") return true;
  const at = Date.parse(until);
  if (Number.isNaN(at)) return false;
  return at > now;
}
