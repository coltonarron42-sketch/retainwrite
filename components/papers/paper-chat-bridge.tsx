"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AssignmentIntake,
  type IntakeCompletePayload,
} from "@/components/stages/stage1/assignment-intake";
import {
  ContinuousCoachChat,
  type ContinuousPaperUpdate,
} from "@/components/stages/chat/continuous-coach-chat";
import { coachLinkWinsOverFlow, showFlowChecksSurface } from "@/lib/papers/active-section";
import { markPaperStartedInPage } from "@/components/stages/chat/continuous-coach-chat";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { Button } from "@/components/ui/button";
import { formatLengthLabel } from "@/lib/assignment/pages-to-words";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { getDemoPaper, type DemoPaper } from "@/lib/demo/store";
import type { FrameworkParagraph } from "@/lib/drafting/framework";
import { resolveDraftFocusSection } from "@/lib/drafting/resume-beat";
import type { PortalSection } from "@/lib/papers/load";
import { laterStepFor, type LaterStep } from "@/lib/papers/resume";
import {
  refreshSharedDocument,
  useSharedDocument,
} from "@/lib/papers/use-shared-document";
import type { PauGradeSeed } from "@/lib/pau-grade/seed-from-autosaves";
import { needsTitlePage } from "@/lib/skeleton/sections";

export type LaterStageChatProps = {
  laterStep?: LaterStep | null;
  promptType: "lesson" | "personal_experience" | "mixed";
  storyAngle: string;
  thesis: string;
  paragraphs: FrameworkParagraph[];
  focusSection: string | null;
  savedContent?: string | null;
  sectionFacts: { key: string; status?: string | null; ideas?: string[] | null }[];
  savedDrafts: Record<string, string | null | undefined>;
  hasStoredFlowAnalysis: boolean;
  initialPauGrade: PauGradeSeed | null;
  assignmentCard: { title: string; subtitle: string } | null;
  sections: PortalSection[];
  flowChecksOpen: boolean;
  initialFlagTurns?: Record<string, { id: string; who: "student" | "pau"; text: string }[]>;
};

type Props = {
  paperId: string;
  demoMode?: boolean;
  openCoach?: boolean;
  initialPaper?: DemoPaper | null;
  initialRequirements?: AssignmentRequirements | null;
  initialRawText?: string;
  storyAnswer?: string | null;
  later?: LaterStageChatProps | null;
  laterStep?: LaterStep | null;
  memoryRecap?: string | null;
  initialConversationTurns?: { id: string; who: "student" | "pau"; text: string }[] | null;
};

const EMPTY_DRAFTS: Record<string, string | null | undefined> = {};
const EMPTY_SECTIONS: PortalSection[] = [];

export function PaperChatBridge({
  paperId,
  demoMode = false,
  openCoach = false,
  initialPaper = null,
  initialRequirements = null,
  initialRawText = "",
  later = null,
  laterStep = null,
  memoryRecap = null,
  initialConversationTurns = null,
}: Props) {
  const [paper, setPaper] = useState<DemoPaper | null | undefined>(() => initialPaper ?? undefined);
  const [liveRequirements, setLiveRequirements] = useState<AssignmentRequirements | null>(
    initialRequirements,
  );
  const [liveRawText, setLiveRawText] = useState<string>(initialRawText);
  const [openingTurn, setOpeningTurn] = useState<string | null>(null);
  const [flowChecksRevealed, setFlowChecksRevealed] = useState(false);
  const [backToChat, setBackToChat] = useState(false);
  const [skeletonOpen, setSkeletonOpen] = useState(false);
  const sharedDoc = useSharedDocument(paperId, { demoMode, skipFetch: !paper });
  const prevSharedTitleRef = useRef<string | null>(sharedDoc.document.title ?? null);

  useEffect(() => {
    const nextSharedTitle = sharedDoc.document.title?.trim() || null;
    if (nextSharedTitle && nextSharedTitle !== prevSharedTitleRef.current) {
      prevSharedTitleRef.current = nextSharedTitle;
      setPaper((prev) => (prev ? { ...prev, title: nextSharedTitle } : prev));
    }
  }, [sharedDoc.document.title]);

  useEffect(() => {
    if (initialPaper) {
      setPaper(initialPaper);
      return;
    }
    setPaper(demoMode ? (getDemoPaper(paperId) ?? null) : null);
  }, [paperId, demoMode, initialPaper]);

  useEffect(() => {
    if (initialRequirements) setLiveRequirements(initialRequirements);
  }, [initialRequirements]);

  useEffect(() => {
    if (initialRawText) setLiveRawText(initialRawText);
  }, [initialRawText]);

  const handleIntakeComplete = (payload: IntakeCompletePayload) => {
    markPaperStartedInPage(paperId);
    setLiveRequirements(payload.requirements);
    setLiveRawText(payload.rawText);
    setOpeningTurn(payload.openingTurn);
    if (!demoMode) {
      void refreshSharedDocument(paperId);
    }
    setPaper((prev) => {
      if (!prev) return prev;
      const citationStyle =
        payload.requirements.citationStyle.value === "other"
          ? payload.requirements.citationStyleOther ?? "other"
          : payload.requirements.citationStyle.value;
      return {
        ...prev,
        current_stage: Math.max(prev.current_stage ?? 1, 2),
        title: payload.title || prev.title,
        course: payload.requirements.course.value ?? prev.course,
        due_date: payload.requirements.dueDate.value ?? prev.due_date,
        assignment_prompt: payload.rawText || prev.assignment_prompt,
        required_length:
          formatLengthLabel(payload.requirements.length.value) ?? prev.required_length,
        citation_style: citationStyle ?? prev.citation_style,
      };
    });
  };

  const handlePaperUpdated = (update: ContinuousPaperUpdate) => {
    if (update.title) {
      setPaper((prev) => (prev ? { ...prev, title: update.title ?? prev.title } : prev));
    }
    if (!demoMode && update.correctedFields?.length) {
      void refreshSharedDocument(paperId);
    }
  };

  if (paper === undefined) {
    return <div className="p-8 font-ds-sans text-[16px] text-ds-muted">Loading…</div>;
  }

  if (!paper) {
    return (
      <div className="mx-auto max-w-lg px-5 py-16">
        <h1 className="font-display text-3xl">Paper not found</h1>
        <Button asChild className="mt-6" variant="secondary">
          <Link href="/app">Back to dashboard</Link>
        </Button>
      </div>
    );
  }

  const resumeScreen = paper.resume?.screen ?? null;
  const allSectionsDone = Boolean(
    later?.sectionFacts?.length &&
      later.sectionFacts.every((item) => item.status === "confirmed"),
  );
  const effectiveLaterStep: LaterStep | null =
    laterStep ??
    later?.laterStep ??
    (flowChecksRevealed ? "flow_checks" : null) ??
    laterStepFor({
      currentStage: paper.current_stage,
      resumeScreen,
      hasDrafts: Boolean(
        later?.savedDrafts &&
          Object.values(later.savedDrafts).some((val) => Boolean(val?.trim())),
      ),
      allSectionsDone,
    });
  const isLaterStage = Boolean(later) || paper.current_stage >= 3 || effectiveLaterStep !== null;
  const effectivePaperStage =
    isLaterStage || flowChecksRevealed ? Math.max(paper.current_stage, 5) : paper.current_stage;
  const showCoach = !isLaterStage && (openCoach || paper.current_stage >= 2);
  const activeStage = isLaterStage || flowChecksRevealed ? effectivePaperStage : showCoach ? 2 : 1;
  const flowByStep =
    effectiveLaterStep === "flow_checks" ||
    effectiveLaterStep === "formatting" ||
    effectiveLaterStep === "export";
  const flowByScreen =
    resumeScreen === "flow_checks" ||
    resumeScreen === "formatting" ||
    resumeScreen === "export";
  const showFlowChecks = showFlowChecksSurface({
    flowChecksRevealed,
    backToChat,
    openCoach: coachLinkWinsOverFlow({
      openCoach,
      currentStage: paper.current_stage,
      laterStep: effectiveLaterStep,
      resumeScreen,
    }),
    isLaterStage,
    flowChecksOpen: Boolean(later?.flowChecksOpen),
    flowByStep,
    flowByScreen,
  });
  const showContinuousChat = !showFlowChecks && (showCoach || isLaterStage);
  const effectivePaperTitle = paper.title?.trim() || sharedDoc.document.title?.trim() || null;
  const resolvedFocusSection =
    later?.focusSection ??
    resolveDraftFocusSection({
      sections: later?.sections ?? EMPTY_SECTIONS,
      drafts: later?.savedDrafts ?? EMPTY_DRAFTS,
      resume: paper.resume,
    });

  return (
    <div className="flex min-h-[70vh] flex-1 flex-col lg:flex-row">
      <div
        data-chat-column
        className={`min-w-0 px-6 pb-24 pt-2 md:px-16 lg:pb-12 ${
          skeletonOpen ? "flex-1 lg:w-[45%] lg:flex-none lg:px-8" : "flex-1"
        }`}
      >
        {showFlowChecks ? (
          <div className="mx-auto w-full max-w-[760px] space-y-6 font-ds-sans">
            <div>
              <button
                type="button"
                className="ds-focus text-[15px] font-semibold text-ds-ink underline underline-offset-4"
                data-back-to-coaching
                onClick={() => {
                  setFlowChecksRevealed(false);
                  setBackToChat(true);
                }}
              >
                Back to coaching chat
              </button>
            </div>
            <FlowChecksStage
              paperId={paperId}
              laterStep={effectiveLaterStep}
              initialPauGrade={later?.initialPauGrade ?? null}
              initialFlagTurns={later?.initialFlagTurns ?? null}
            />
          </div>
        ) : showContinuousChat ? (
          <ContinuousCoachChat
            paperId={paperId}
            demoMode={demoMode}
            paperTitle={effectivePaperTitle}
            requiredLength={paper.required_length}
            focusSection={resolvedFocusSection}
            initialOpeningTurn={openingTurn}
            memoryRecap={memoryRecap}
            initialTurns={initialConversationTurns}
            initialPauGrade={later?.initialPauGrade ?? null}
            assignmentPrompt={paper.assignment_prompt}
            onOpenFlowChecks={() => {
              setBackToChat(false);
              setFlowChecksRevealed(true);
            }}
            onPaperUpdated={handlePaperUpdated}
          />
        ) : (
          <div className="font-ds-sans text-ds-ink">
            <AssignmentIntake
              paperId={paperId}
              demoMode={demoMode}
              accountPaper={demoMode ? null : paper}
              initialRequirements={liveRequirements}
              initialRawText={liveRawText}
              onIntakeComplete={handleIntakeComplete}
            />
          </div>
        )}
      </div>
      <SkeletonDock
        paperId={paperId}
        stage={activeStage}
        paperStage={effectivePaperStage}
        demoMode={demoMode}
        surface="workspace"
        open={skeletonOpen}
        onOpenChange={setSkeletonOpen}
        paperTitle={effectivePaperTitle}
        titlePage={needsTitlePage({
          formattingRules: liveRequirements?.formattingRules.value ?? null,
          citationStyle: liveRequirements?.citationStyle.value ?? null,
          text: liveRawText,
        })}
      />
    </div>
  );
}
