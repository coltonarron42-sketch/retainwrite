import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { PAU_GRADE_SCREEN } from "@/lib/flow-checks/types";
import { loadPaperPortal } from "@/lib/papers/load";

type Props = { params: Promise<{ paperId: string }> };

/** Placeholder grade screen after flow checks. */
export default async function PauGradePage({ params }: Props) {
  const { paperId } = await params;
  const access = await requireUser(`/app/papers/${paperId}/pau-grade`);
  if (access.kind !== "user") notFound();
  const portal = await loadPaperPortal(access.session.id, paperId);
  if (!portal) notFound();
  const onGrade = portal.paper.resume?.screen === PAU_GRADE_SCREEN;

  return (
    <main className="mx-auto max-w-[720px] px-6 py-12 font-ds-sans md:px-16">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Pau&apos;s grade</p>
      <h1 className="mt-2 font-display text-[32px] font-semibold leading-[1.2] text-ds-ink">
        {portal.paper.title || "Untitled paper"}
      </h1>
      <p className="mt-4 text-[16px] leading-[1.6] text-ds-muted">
        {onGrade
          ? "Grade details will live here. Flow checks are done for now."
          : "Complete flow checks first to open Pau's grade."}
      </p>
      <div className="mt-8 flex flex-wrap gap-4">
        <Link href={`/app/papers/${paperId}`} className="ds-btn-primary">
          Back to the skeleton
        </Link>
        <Link href="/app" className="ds-focus text-[16px] font-semibold text-ds-ink">
          Your papers
        </Link>
      </div>
    </main>
  );
}