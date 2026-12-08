import { notFound } from "next/navigation";
import { PauGradeStage } from "@/components/stages/pau-grade/pau-grade-stage";
import { requireUser } from "@/lib/auth/require-user";
import { draftSectionsFromSession } from "@/lib/papers/draft-sections";
import { loadPaperPortal } from "@/lib/papers/load";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";

type Props = { params: Promise<{ paperId: string }> };

export default async function PauGradePage({ params }: Props) {
  const { paperId } = await params;
  const access = await requireUser(`/app/papers/${paperId}/pau-grade`);
  if (access.kind !== "user") notFound();
  const portal = await loadPaperPortal(access.session.id, paperId);
  if (!portal) notFound();
  const emptyTitles = emptyConfirmedTitles(portal.sections, portal.drafts);
  const draftSections = draftSectionsFromSession(
    portal.sections.length
      ? {
          sections: portal.sections.map((s) => ({
            key: s.key,
            title: s.title,
            kind: s.kind,
            status: s.status,
            ideas: s.ideas,
            lockedNotes: s.lockedNotes,
            skeletonTitle: s.skeletonTitle,
          })),
        }
      : null,
  );

  return (
    <main className="mx-auto max-w-[720px] px-6 py-12 font-ds-sans md:px-16">
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Pau&apos;s grade</p>
      <h1 className="mt-2 font-display text-[32px] font-semibold leading-[1.2] text-ds-ink">
        {portal.paper.title || "Untitled paper"}
      </h1>
      <div className="mt-8">
        <PauGradeStage
          paperId={paperId}
          title={portal.paper.title || "Untitled paper"}
          draftSections={draftSections}
          drafts={portal.drafts}
          emptyTitles={emptyTitles}
        />
      </div>
    </main>
  );
}