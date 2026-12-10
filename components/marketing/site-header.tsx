import Link from "next/link";
import { LogOutButton } from "@/components/auth/log-out-button";
import { Button } from "@/components/ui/button";
import { isSignedIn } from "@/lib/auth/current-user";
import { headerAuthHref } from "@/lib/auth/site-url";

type Props = {
  /** Logo only, for pages the student should finish (password reset). */
  minimal?: boolean;
  /** PLAN.md 8 Editorial-Warm styling. Only the homepage uses it so far. */
  tone?: "default" | "editorial";
  /** When set, header Log in / Sign up links keep this validated internal `next`. */
  authNext?: string;
};

export async function SiteHeader({ minimal = false, tone = "default", authNext }: Props = {}) {
  const signedIn = minimal ? false : await isSignedIn();
  const editorial = tone === "editorial";
  const loginHref = headerAuthHref("/login", authNext);
  const signupHref = headerAuthHref("/signup", authNext);

  if (editorial) {
    return (
      <header className="border-b border-ds-border px-6 py-4 md:px-16">
        <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Link href="/" className="ds-focus inline-flex shrink-0 rounded-[8px]">
            <img
              src="/brand/RetainWrite-lockup-horizontal-light.svg"
              alt="RetainWrite"
              className="h-8 w-auto md:h-10"
            />
          </Link>
          {minimal ? null : (
            <nav className="flex flex-wrap items-center gap-x-2 gap-y-2 md:gap-x-4">
              <Link
                href="/ai-checker"
                className="ds-focus hidden whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] text-ds-muted transition-colors duration-150 hover:text-ds-ink sm:inline"
              >
                AI checker
              </Link>
              <Link
                href="/pricing"
                className="ds-focus hidden whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] text-ds-muted transition-colors duration-150 hover:text-ds-ink sm:inline"
              >
                Pricing
              </Link>
              {signedIn ? (
                <>
                  <Link href="/app" className="ds-btn-primary whitespace-nowrap">
                    My papers
                  </Link>
                  <LogOutButton className="ds-focus whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] font-semibold text-ds-ink transition-colors duration-150 hover:text-ds-muted" />
                </>
              ) : (
                <>
                  <Link
                    href={loginHref}
                    className="ds-focus whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] font-semibold text-ds-ink transition-colors duration-150 hover:text-ds-muted"
                  >
                    Log in
                  </Link>
                  <Link href={signupHref} className="ds-btn-primary whitespace-nowrap">
                    Sign up
                  </Link>
                </>
              )}
            </nav>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 md:px-8">
        <Link href="/" className="inline-flex shrink-0 rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent">
          <img
            src="/brand/RetainWrite-lockup-horizontal-light.svg"
            alt="RetainWrite"
            className="h-8 w-auto md:h-10"
          />
        </Link>
        {minimal ? null : (
          <nav className="flex items-center gap-2 md:gap-3">
            <Link
              href="/ai-checker"
              className="hidden text-sm font-medium text-ds-muted hover:text-ds-ink sm:inline"
            >
              AI checker
            </Link>
            <Link
              href="/pricing"
              className="hidden text-sm font-medium text-ds-muted hover:text-ds-ink sm:inline"
            >
              Pricing
            </Link>
            {signedIn ? (
              <>
                <Button asChild size="sm" variant="secondary">
                  <Link href="/app">My papers</Link>
                </Button>
                <LogOutButton className="text-sm font-medium text-ds-ink hover:text-ds-muted" />
              </>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link href={loginHref}>Log in</Link>
                </Button>
                <Button asChild size="sm" variant="secondary">
                  <Link href={signupHref}>Sign up</Link>
                </Button>
              </>
            )}
          </nav>
        )}
      </div>
    </header>
  );
}
