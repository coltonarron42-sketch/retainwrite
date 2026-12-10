import { AppHeaderNav, PaperSessionHeader } from "@/components/app/paper-session-header";
import { DemoLossBanner } from "@/components/app/demo-loss-banner";
import { requireUser } from "@/lib/auth/require-user";
import { LocalUserScope } from "@/components/app/local-user-scope";

/**
 * Signed-in shell, PLAN.md section 8 (Editorial-Warm). Only the frame (page
 * background, banner, header) is restyled here; Stage content keeps its own styles.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const access = await requireUser("/app");
  const accessKind = access.kind === "user" ? "user" : access.kind === "demo" ? "demo" : "guest";

  return (
    <div className="flex min-h-screen flex-col bg-ds-page">
      {access.kind !== "user" ? <DemoLossBanner /> : null}
      <PaperSessionHeader nav={<AppHeaderNav accessKind={accessKind} />} />
      <LocalUserScope
        userId={access.kind === "user" ? access.session.id : access.kind === "demo" ? "demo" : null}
      >
        {children}
      </LocalUserScope>
    </div>
  );
}