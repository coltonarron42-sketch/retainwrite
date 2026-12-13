import { notFound } from "next/navigation";
import { DemoPaperHome, PaperHome } from "@/components/papers/paper-home";
import { requireUser } from "@/lib/auth/require-user";
import { loadPaperPortal } from "@/lib/papers/load";
import { paperLaterStep, paperListLaterStatus } from "@/lib/papers/status";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";
import { paperSectionsFromLoop } from "@/lib/skeleton/sections";

type Props = { params: Promise<{ paperId: string }> };

export default async function PaperIndexPage({ params }: Props) {
  const { paperId } = await params;
  const access = await requireUser(`/app/papers/${paperId}`);
  if (access.kind !== "user") return <DemoPaperHome paperId={paperId} />;

  const portal = await loadPaperPortal(access.session.id, paperId);
  if (!portal) notFound();

  const rows = portal.sections.length
    ? paperSectionsFromLoop(
        portal.sections.map((section) => ({
          key: section.key,
          kind: section.kind,
          status: section.status,
          ideas: section.ideas,
          title: section.title,
          skeletonTitle: section.skeletonTitle,
          skeletonSummary: section.skeletonSummary,
        })),
      )
    : [];

  const draftSections = portal.sections
    .filter((s) => s.status === "confirmed")
    .map((s) => ({
      key: s.key,
      title: (s.skeletonTitle || s.title).replace(/\s+/g, " ").trim(),
      kind: s.kind,
      status: s.status,
      ideas: s.ideas,
    }));

  const confirmed = portal.sections.filter((s) => s.status === "confirmed");
  const allSectionsDone = portal.sections.length > 0 && confirmed.length === portal.sections.length;
  const statusInput = {
    current_stage: portal.paper.current_stage,
    resume: portal.paper.resume,
    hasDraft: Object.keys(portal.drafts).length > 0,
    emptySection: emptyConfirmedTitles(portal.sections, portal.drafts).length > 0,
    flow_progress_raw: portal.flowProgressRaw,
    all_sections_done: allSectionsDone,
  };
  const laterStep = paperLaterStep(statusInput);
  const status = paperListLaterStatus(statusInput);

  return (
    <PaperHome
      mode="live"
      paperId={paperId}
      title={portal.paper.title || "Untitled paper"}
      status={status}
      laterStep={laterStep}
      stage={portal.paper.current_stage}
      rows={rows}
      drafts={portal.drafts}
      resume={portal.paper.resume}
      draftSections={draftSections}
    />
  );
}
