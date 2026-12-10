"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { hasSupabaseConfig } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";

export function AiCheckerHeaderNav() {
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!hasSupabaseConfig()) return;
    const supabase = createClient();
    void supabase.auth.getUser().then(({ data }) => {
      const email = data.user?.email?.trim();
      setSignedInEmail(email || null);
    });
  }, []);

  return (
    <header className="border-b border-[#2a3140] px-5 py-4 md:px-10">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4">
        <Link href="/" className="ds-focus rounded-lg text-sm font-semibold tracking-wide text-[#c9b896]">
          Retain and Write
        </Link>
        <nav className="flex items-center gap-4 text-sm text-[#a8b0c0]" data-ai-checker-header-nav>
          <Link href="/pricing" className="ds-focus rounded-lg hover:text-[#e9e4da]">
            Pricing
          </Link>
          {signedInEmail ? (
            <>
              <Link href="/app" className="ds-focus rounded-lg hover:text-[#e9e4da]" data-ai-checker-signed-in-app>
                My papers
              </Link>
              <span className="text-[#c5cdd9]" data-ai-checker-signed-in-email>
                {signedInEmail}
              </span>
            </>
          ) : (
            <Link href="/login" className="ds-focus rounded-lg hover:text-[#e9e4da]" data-ai-checker-sign-in>
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}