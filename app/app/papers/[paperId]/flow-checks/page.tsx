import Link from "next/link";
import { notFound } from "next/navigation";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { flowChecksPortalOpen } from "@/lib/drafting/flow-recheck";
import { requireUser } from "@/lib/auth/require-user";
import { loadPaperPortal } from "@/lib/papers/load";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";

type Props = { params: Promise<{ paperId: string }> };

/** Flow checks after drafting. Not Gate 2. */
export default async function FlowChecksPage({ params }: Props) {
  const { paperId } = await params;
  const access = await requireUser(`/app/papers/${paperId}/flow-checks`);
  if (access.kind !== "user") notFound();
  const portal = await loadPaperPortal(access.session.id, paperId);
  if (!portal) notFound();
  const storedAnalysis = await readFlowAnalysis(paperId, access.session.id);
  const canOpen = flowChecksPortalOpen({
    resumeScreen: portal.paper.resume?.screen ?? null,
    hasStoredAnalysis: Boolean(storedAnalysis),
    sections: portal.sections.map((section) => ({ key: section.key, status: section.status })),
    drafts: portal.drafts,
  });

  return (
    <main className="mx-auto max-w-[720px] px-6 py-12 font-ds-sans md:px-16">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Flow checks</p>
      <h1 className="mt-2 font-display text-[32px] font-semibold leading-[1.2] text-ds-ink">
        {portal.paper.title || "Untitled paper"}
      </h1>
      {canOpen ? (
        <div className="mt-8">
          <FlowChecksStage paperId={paperId} />
        </div>
      ) : (
        <>
          <p className="mt-4 text-[16px] leading-[1.6] text-ds-muted">
            Finish your conclusion in drafting to open flow checks here.
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href={`/app/papers/${paperId}`} className="ds-btn-primary">
              Back to the skeleton
            </Link>
            <Link href="/app" className="ds-focus text-[16px] font-semibold text-ds-ink">
              Your papers
            </Link>
          </div>
        </>
      )}
    </main>
  );
}