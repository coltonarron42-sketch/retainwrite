import { notFound, redirect } from "next/navigation";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { requireUser } from "@/lib/auth/require-user";
import { draftingSectionAllowed, planForDrafting } from "@/lib/drafting/write-order";
import { loadPaperPortal } from "@/lib/papers/load";
import { editPageLabel } from "@/lib/papers/status";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";

type Props = {
  params: Promise<{ paperId: string }>;
  searchParams: Promise<{ section?: string }>;
};

/** Sentence-by-sentence drafting for one locked section. Not a later product stage. */
export default async function DraftSectionPage({ params, searchParams }: Props) {
  const { paperId } = await params;
  const { section } = await searchParams;
  const access = await requireUser(`/app/papers/${paperId}/draft`);
  if (access.kind !== "user") redirect(`/app/papers/${paperId}`);
  if (!section) redirect(`/app/papers/${paperId}`);

  const portal = await loadPaperPortal(access.session.id, paperId);
  if (!portal) notFound();

  const locked = portal.sections.filter((item) => item.status === "confirmed");
  const target = locked.find((item) => item.key === section);
  if (!target) redirect(`/app/papers/${paperId}`);

  const emptySection = emptyConfirmedTitles(portal.sections, portal.drafts).length > 0;
  const facts = locked.map((item) => ({
    key: item.key,
    title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
    kind: item.kind,
    ideas: item.ideas,
    status: "confirmed" as const,
  }));
  const paragraphs = planForDrafting(facts);
  if (!draftingSectionAllowed({ key: target.key, kind: target.kind }, facts, portal.drafts)) {
    redirect(`/app/papers/${paperId}`);
  }

  return (
    <div className="mx-auto w-full max-w-[760px] px-6 py-8 font-ds-sans">
      <a href={`/app/papers/${paperId}`} className="ds-focus text-[16px] font-semibold text-ds-ink" data-back-skeleton>
        Back to the skeleton
      </a>
      <div className="mt-6">
        <DraftingStage
          paperId={paperId}
          promptType={portal.promptType}
          storyAngle={portal.storyAngle}
          thesis={portal.thesis}
          lessonConcept={null}
          paragraphs={paragraphs}
          focusSection={target.key}
          paperStage={portal.paper.current_stage}
          exitHref="/app"
          persistProgress={false}
          keepReady={portal.paper.resume?.screen === "ready" && !emptySection}
          savedContent={
            Object.prototype.hasOwnProperty.call(portal.drafts, target.key) ? portal.drafts[target.key] : undefined
          }
          sectionFacts={portal.sections.map((item) => ({
            key: item.key,
            status: item.status,
            ideas: item.ideas,
          }))}
          savedDrafts={portal.drafts}
          stageLabel={editPageLabel(portal.paper, {
            hasDraft: Object.keys(portal.drafts).length > 0,
            emptySection,
          })}
          sections={locked.map((item) => ({
            key: item.key,
            title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
            kind: item.kind,
            mode: item.mode,
            ideas: item.ideas,
            lockedNotes: item.lockedNotes,
            chosenLead: item.chosenLead,
            teachAspect: item.teachAspect,
          }))}
        />
      </div>
    </div>
  );
}
