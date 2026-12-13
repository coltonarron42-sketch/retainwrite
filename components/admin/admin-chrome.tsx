import Link from "next/link";
import { LogOutButton } from "@/components/auth/log-out-button";

export function AdminChrome({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-ds-page text-ds-ink">
      <header className="border-b border-ds-border px-6 py-4">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-4">
          <Link href="/" className="ds-focus inline-flex rounded-[8px]">
            <img
              src="/brand/RetainWrite-lockup-horizontal-light.svg"
              alt="RetainWrite"
              className="h-8 w-auto md:h-10"
            />
          </Link>
          <LogOutButton className="ds-focus whitespace-nowrap rounded-[8px] px-2 py-2 text-[16px] font-semibold text-ds-ink" />
        </div>
      </header>
      <main className="mx-auto max-w-[1100px] px-6 py-12 font-ds-sans">
        <h1 className="font-display text-[32px] font-semibold text-ds-ink">{title}</h1>
        {children}
      </main>
    </div>
  );
}
