import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { requireUser } from "@/lib/auth/require-user";
import { planFromLockedSections } from "@/lib/drafting/locked-plan";
import { loadPaperPortal } from "@/lib/papers/load";
import { editPageLabel } from "@/lib/papers/status";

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

  const paragraphs = planFromLockedSections(
    locked.map((item) => ({
      key: item.key,
      title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
      kind: item.kind,
      ideas: item.ideas,
      status: "confirmed",
    })),
  );

  return (
    <div className="mx-auto w-full max-w-[760px] px-6 py-8 font-ds-sans">
      <Link href={`/app/papers/${paperId}`} className="ds-focus text-[16px] font-semibold text-ds-ink">
        Back to the skeleton
      </Link>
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
          keepReady={portal.paper.resume?.screen === "ready"}
          savedContent={
            Object.prototype.hasOwnProperty.call(portal.drafts, target.key) ? portal.drafts[target.key] : undefined
          }
          stageLabel={editPageLabel(portal.paper, { hasDraft: Object.keys(portal.drafts).length > 0 })}
          sections={locked.map((item) => ({
            key: item.key,
            title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
            kind: item.kind,
            mode: item.mode,
            ideas: item.ideas,
            chosenLead: item.chosenLead,
            teachAspect: item.teachAspect,
          }))}
        />
      </div>
    </div>
  );
}
