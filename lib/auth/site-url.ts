import { SITE_URL } from "@/lib/config";

function usableOrigin(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/localhost|127\.0\.0\.1/i.test(trimmed)) return null;
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProtocol.replace(/\/$/, "");
}

/** Public origin for auth emails. Env first, then Vercel, never localhost. */
export function getAuthSiteUrl(): string {
  return (
    usableOrigin(process.env.NEXT_PUBLIC_SITE_URL) ||
    usableOrigin(process.env.VERCEL_URL) ||
    SITE_URL.replace(/\/$/, "")
  );
}

export function getEmailConfirmRedirectTo(nextPath = "/app"): string {
  const next = safeInternalPath(nextPath);
  // Point confirmation emails at our domain's token-hash handler (Safari/Gmail safe).
  return `${getAuthSiteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`;
}

export function isSafeInternalPath(path: string): boolean {
  if (!path || /[\s\u0000-\u001F\u007F]/.test(path) || path.includes("\\")) return false;
  return path.startsWith("/") && !path.startsWith("//");
}

export function safeInternalPath(raw: string | null | undefined, fallback = "/app"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!isSafeInternalPath(trimmed)) return fallback;
  return trimmed;
}

/** Safe `next` query on the current page, when present and valid (not defaulted). */
export function safeAuthNextFromQuery(raw: string | null | undefined): string | undefined {
  if (raw == null || raw === "") return undefined;
  if (!isSafeInternalPath(raw)) return undefined;
  return raw;
}

export function safeFormNext(raw: FormDataEntryValue | null): string {
  return safeInternalPath(typeof raw === "string" ? raw : null, "/app");
}

/** Login, signup, and other auth screens that accept a validated internal `next` query. */
export function authPathWithNext(
  path: "/login" | "/signup" | "/forgot-password",
  nextPath?: string,
  fallback = "/app",
): string {
  const safe = safeInternalPath(nextPath, fallback);
  if (safe === fallback) return path;
  return `${path}?next=${encodeURIComponent(safe)}`;
}

export function headerAuthHref(
  path: "/login" | "/signup",
  authNext?: string | null,
): string {
  const safe = authNext ? safeAuthNextFromQuery(authNext) : undefined;
  if (!safe) return path;
  return `${path}?next=${encodeURIComponent(safe)}`;
}

export function authErrorMessage(code: string | null | undefined): string {
  switch (code) {
    case "missing_token":
      return "That confirmation link is incomplete. Request a new email and try again.";
    case "exchange_failed":
      return "We couldn't verify that link. It may have expired — request a new confirmation email.";
    case "otp_expired":
      return "That confirmation link expired. Sign up again or request a new confirmation email.";
    case "otp_disabled":
      return "Email confirmation is temporarily unavailable. Continue in demo mode or try again later.";
    case "access_denied":
      return "Confirmation was denied. Try a fresh link from your email.";
    case "auth":
      return "Email confirmation failed. Try the link again, or continue in demo mode.";
    default:
      return "Email confirmation failed. Try a fresh link, or continue in demo mode while we sort it out.";
  }
}
