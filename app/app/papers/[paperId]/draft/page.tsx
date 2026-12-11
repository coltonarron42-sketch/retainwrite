import { notFound, redirect } from "next/navigation";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { requireUser } from "@/lib/auth/require-user";
import { defaultDraftSectionKey, draftingSectionAllowed, planForDrafting } from "@/lib/drafting/write-order";
import { loadPaperPortal } from "@/lib/papers/load";
import { loadCoachingPasteBlocklist } from "@/lib/papers/load-coaching-paste-blocklist";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";

type Props = {
  params: Promise<{ paperId: string }>;
  searchParams: Promise<{ section?: string; locked?: string }>;
};

/** Sentence-by-sentence drafting for one locked section. Not a later product stage. */
export default async function DraftSectionPage({ params, searchParams }: Props) {
  const { paperId } = await params;
  const { section, locked: lockedQuery } = await searchParams;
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
    const next = defaultDraftSectionKey({ sections: facts, drafts: portal.drafts });
    if (next && next !== target.key) {
      redirect(
        `/app/papers/${paperId}/draft?section=${encodeURIComponent(next)}&locked=${encodeURIComponent(target.key)}`,
      );
    }
    redirect(`/app/papers/${paperId}`);
  }

  const lockedKey = typeof lockedQuery === "string" && lockedQuery.trim() ? lockedQuery.trim() : null;
  const lockedSection = lockedKey ? locked.find((item) => item.key === lockedKey) : null;
  const lockedTabNote =
    lockedSection && lockedSection.key !== target.key
      ? `${(lockedSection.skeletonTitle || lockedSection.title).replace(/\s+/g, " ").trim()} unlocks after every body section has your words. You're on ${(target.skeletonTitle || target.title).replace(/\s+/g, " ").trim()} now.`
      : null;
  const [blockedCoachingExamples, flowAnalysis] = await Promise.all([
    loadCoachingPasteBlocklist(paperId, access.session.id),
    readFlowAnalysis(paperId, access.session.id),
  ]);
  const hasStoredFlowAnalysis = Boolean(flowAnalysis);

  return (
    <div className="mx-auto w-full max-w-[760px] px-6 py-8 font-ds-sans">
      <a href={`/app/papers/${paperId}`} className="ds-focus text-[16px] font-semibold text-ds-ink" data-back-skeleton>
        Back to the skeleton
      </a>
      <div className="mt-6">
        <DraftingStage
          paperId={paperId}
          assignmentCard={{
            title: portal.paper.title?.trim() || "Your assignment",
            subtitle: portal.paper.required_length?.trim()
              ? `Assignment · ${portal.paper.required_length.trim()}`
              : "Assignment",
          }}
          promptType={portal.promptType}
          storyAngle={portal.storyAngle}
          thesis={portal.thesis}
          lessonConcept={null}
          paragraphs={paragraphs}
          focusSection={target.key}
          paperStage={portal.paper.current_stage}
          exitHref="/app"
          persistProgress={false}
          keepReady={false}
          savedContent={
            Object.prototype.hasOwnProperty.call(portal.drafts, target.key) ? portal.drafts[target.key] : undefined
          }
          sectionFacts={portal.sections.map((item) => ({
            key: item.key,
            status: item.status,
            ideas: item.ideas,
          }))}
          savedDrafts={portal.drafts}
          stageLabel="Drafting"
          lockedTabNote={lockedTabNote}
          blockedCoachingExamples={blockedCoachingExamples}
          hasStoredFlowAnalysis={hasStoredFlowAnalysis}
          initialPauGrade={portal.pauGradeSeed}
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
