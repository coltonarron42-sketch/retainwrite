import { notFound } from "next/navigation";
import { PaperChatBridge, type LaterStageChatProps } from "@/components/papers/paper-chat-bridge";
import { requireUser } from "@/lib/auth/require-user";
import { flowChecksPortalOpen } from "@/lib/drafting/flow-recheck";
import { planFromLockedSections } from "@/lib/drafting/locked-plan";
import { orderConfirmedSections, pickDefaultSectionKey } from "@/lib/drafting/resume-beat";
import { loadAccountPaper, loadPaperPortal } from "@/lib/papers/load";
import { readFlowAnalysis } from "@/lib/server/flow-checks/store";

type Props = {
  params: Promise<{ paperId: string }>;
  searchParams: Promise<{ mode?: string; section?: string; skeletonSection?: string }>;
};

export default async function PaperChatPage({ params, searchParams }: Props) {
  const { paperId } = await params;
  const query = await searchParams;
  const openCoach =
    query.mode === "coach" || Boolean(query.section) || Boolean(query.skeletonSection);

  const access = await requireUser(`/app/papers/${paperId}/chat`);
  if (access.kind === "user") {
    const loaded = await loadAccountPaper(access.session.id, paperId);
    if (!loaded) notFound();
    let initialPaper = loaded.paper;
    let later: LaterStageChatProps | null = null;
    if (loaded.paper.current_stage >= 3) {
      const [portal, flowAnalysis] = await Promise.all([
        loadPaperPortal(access.session.id, paperId),
        readFlowAnalysis(paperId, access.session.id),
      ]);
      if (portal) {
        initialPaper = portal.paper;
        const confirmed = portal.sections.filter((item) => item.status === "confirmed");
        const activeSections = confirmed.length ? confirmed : portal.sections;
        const normalized = activeSections.map((item) => ({
          ...item,
          title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
          status: "confirmed" as const,
        }));
        const paragraphs = planFromLockedSections(orderConfirmedSections(normalized));
        const requestedSection =
          typeof query.section === "string" && query.section.trim() ? query.section.trim() : null;
        const matchedSection =
          requestedSection && normalized.some((item) => item.key === requestedSection)
            ? requestedSection
            : null;
        const focusSection =
          matchedSection ??
          pickDefaultSectionKey({
            sections: normalized,
            drafts: portal.drafts,
            resumeSectionKey: portal.paper.resume?.sectionKey ?? null,
          });
        const resumeScreen = portal.paper.resume?.screen ?? null;
        const flowChecksOpen =
          resumeScreen === "flow_checks" ||
          resumeScreen === "formatting" ||
          resumeScreen === "export" ||
          flowChecksPortalOpen({
            resumeScreen,
            hasStoredAnalysis: Boolean(flowAnalysis),
            sections: portal.sections.map((section) => ({
              key: section.key,
              status: section.status,
            })),
            drafts: portal.drafts,
          });
        later = {
          promptType: portal.promptType,
          storyAngle: portal.storyAngle,
          thesis: portal.thesis,
          paragraphs,
          focusSection,
          savedContent:
            focusSection && Object.prototype.hasOwnProperty.call(portal.drafts, focusSection)
              ? portal.drafts[focusSection]
              : undefined,
          sectionFacts: portal.sections.map((item) => ({
            key: item.key,
            status: item.status,
            ideas: item.ideas,
          })),
          savedDrafts: portal.drafts,
          hasStoredFlowAnalysis: Boolean(flowAnalysis),
          initialPauGrade: portal.pauGradeSeed,
          assignmentCard: {
            title: portal.paper.title?.trim() || "Your assignment",
            subtitle: portal.paper.required_length?.trim()
              ? `Assignment · ${portal.paper.required_length.trim()}`
              : "Assignment",
          },
          sections: normalized,
          flowChecksOpen,
        };
      }
    }
    return (
      <PaperChatBridge
        paperId={paperId}
        demoMode={false}
        openCoach={openCoach}
        initialPaper={initialPaper}
        initialRequirements={loaded.requirements}
        initialRawText={loaded.rawText}
        storyAnswer={loaded.storyAnswer}
        later={later}
      />
    );
  }

  return <PaperChatBridge paperId={paperId} demoMode openCoach={openCoach} />;
}
