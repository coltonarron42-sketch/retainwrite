import { notFound } from "next/navigation";
import { PaperChatBridge, type LaterStageChatProps } from "@/components/papers/paper-chat-bridge";
import { requireUser } from "@/lib/auth/require-user";
import { flowChecksPortalOpen } from "@/lib/drafting/flow-recheck";
import { planFromLockedSections } from "@/lib/drafting/locked-plan";
import { orderConfirmedSections, resolveDraftFocusSection } from "@/lib/drafting/resume-beat";
import { loadAccountPaper, loadPaperPortal, type AccountPaperLoad } from "@/lib/papers/load";
import { laterStepFor, type LaterStep } from "@/lib/papers/resume";
import { emptyConfirmedTitles } from "@/lib/papers/student-paper";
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
    const loaded: AccountPaperLoad | null = await loadAccountPaper(access.session.id, paperId);
    if (!loaded) notFound();
    let initialPaper = loaded.paper;
    let later: LaterStageChatProps | null = null;
    let laterStep: LaterStep | null = null;
    let memoryRecap: string | null = null;
    let initialConversationTurns: { id: string; who: "student" | "pau"; text: string }[] | null = null;
    if (loaded.paper.current_stage >= 2) {
      const portal = await loadPaperPortal(access.session.id, paperId, loaded);
      if (portal) {
        memoryRecap = portal.memoryRecap ?? null;
        initialConversationTurns = portal.initialConversationTurns ?? null;
        const hasStoredFlowAnalysis =
          portal.hasStoredFlowAnalysis !== undefined
            ? portal.hasStoredFlowAnalysis
            : Boolean(await readFlowAnalysis(paperId, access.session.id));
        initialPaper = portal.paper;
        const confirmed = portal.sections.filter((item) => item.status === "confirmed");
        const allSectionsDone = portal.sections.length > 0 && confirmed.length === portal.sections.length;
        const confirmedKeys = new Set(confirmed.map((item) => item.key));
        const hasDrafts = Object.entries(portal.drafts).some(
          ([key, value]) =>
            Boolean(value?.trim()) && (confirmedKeys.size === 0 || confirmedKeys.has(key)),
        );
        const emptySection =
          Object.keys(portal.drafts).length > 0 &&
          emptyConfirmedTitles(portal.sections, portal.drafts).length > 0;
        const resumeScreen = portal.paper.resume?.screen ?? null;
        laterStep = laterStepFor({
          currentStage: portal.paper.current_stage,
          resumeScreen,
          flowProgressRaw: portal.flowProgressRaw,
          hasDrafts,
          emptySection,
          allSectionsDone,
        });
        if (laterStep) {
          const activeSections = confirmed.length ? confirmed : portal.sections;
          const normalized = activeSections.map((item) => ({
            ...item,
            title: (item.skeletonTitle || item.title).replace(/\s+/g, " ").trim(),
            status: "confirmed" as const,
          }));
          const paragraphs = planFromLockedSections(orderConfirmedSections(normalized));
          const requestedSection =
            typeof query.section === "string" && query.section.trim() ? query.section.trim() : null;
          const focusSection = resolveDraftFocusSection({
            sections: normalized,
            drafts: portal.drafts,
            resume: portal.paper.resume,
            requestedSection,
          });
          const flowChecksOpen =
            laterStep === "flow_checks" ||
            laterStep === "formatting" ||
            laterStep === "export" ||
            flowChecksPortalOpen({
              resumeScreen,
              hasStoredAnalysis: hasStoredFlowAnalysis,
              sections: portal.sections.map((section) => ({
                key: section.key,
                status: section.status,
              })),
              drafts: portal.drafts,
            });
          later = {
            laterStep,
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
            hasStoredFlowAnalysis,
            initialPauGrade: portal.pauGradeSeed,
            assignmentCard: {
              title: portal.paper.title?.trim() || "Your assignment",
              subtitle: portal.paper.required_length?.trim()
                ? `Assignment · ${portal.paper.required_length.trim()}`
                : "Assignment",
            },
            sections: normalized,
            flowChecksOpen,
            initialFlagTurns: portal.flagAskTurns,
          };
        }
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
        laterStep={laterStep}
        memoryRecap={memoryRecap}
        initialConversationTurns={initialConversationTurns}
      />
    );
  }

  return <PaperChatBridge paperId={paperId} demoMode openCoach={openCoach} />;
}
