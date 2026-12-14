"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AssignmentIntake,
  type IntakeCompletePayload,
} from "@/components/stages/stage1/assignment-intake";
import { CoachingLoop } from "@/components/stages/loop/coaching-loop";
import { DraftingStage } from "@/components/stages/drafting/drafting-stage";
import { FlowChecksStage } from "@/components/stages/flow-checks/flow-checks-stage";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { Button } from "@/components/ui/button";
import { formatLengthLabel } from "@/lib/assignment/pages-to-words";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { questionOf } from "@/lib/copy/sentences";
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
};

const EMPTY_FACTS: { key: string; status?: string | null; ideas?: string[] | null }[] = [];
const EMPTY_DRAFTS: Record<string, string | null | undefined> = {};
const EMPTY_SECTIONS: PortalSection[] = [];
const EMPTY_BLOCKED: string[] = [];

export function PaperChatBridge({
  paperId,
  demoMode = false,
  openCoach = false,
  initialPaper = null,
  initialRequirements = null,
  initialRawText = "",
  storyAnswer = null,
  later = null,
  laterStep = null,
  memoryRecap = null,
}: Props) {
  const [paper, setPaper] = useState<DemoPaper | null | undefined>(() => initialPaper ?? undefined);
  const [liveRequirements, setLiveRequirements] = useState<AssignmentRequirements | null>(
    initialRequirements,
  );
  const [liveRawText, setLiveRawText] = useState<string>(initialRawText);
  const [openingTurn, setOpeningTurn] = useState<string | null>(null);
  const [flowChecksRevealed, setFlowChecksRevealed] = useState(false);
  const [enteredLaterStep, setEnteredLaterStep] = useState<LaterStep | null>(null);
  const [skeletonOpen, setSkeletonOpen] = useState(false);
  const sharedDoc = useSharedDocument(paperId, { demoMode, skipFetch: !paper });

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
    enteredLaterStep ??
    laterStep ??
    later?.laterStep ??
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
  const effectivePaperStage = isLaterStage ? Math.max(paper.current_stage, 5) : paper.current_stage;
  const showCoach = !isLaterStage && (openCoach || paper.current_stage >= 2);
  const activeStage = isLaterStage ? effectivePaperStage : showCoach ? 2 : 1;
  const flowByStep =
    effectiveLaterStep === "flow_checks" ||
    effectiveLaterStep === "formatting" ||
    effectiveLaterStep === "export";
  const flowByScreen =
    resumeScreen === "flow_checks" ||
    resumeScreen === "formatting" ||
    resumeScreen === "export";
  const showFlowChecks =
    isLaterStage && Boolean(later?.flowChecksOpen || flowChecksRevealed || flowByStep || flowByScreen);
  const effectivePaperTitle = paper.title?.trim() || sharedDoc.document.title?.trim() || null;

  return (
    <div className="flex min-h-[70vh] flex-1 flex-col lg:flex-row">
      <div
        data-chat-column
        className={`min-w-0 px-6 pb-24 pt-2 md:px-16 lg:pb-12 ${
          skeletonOpen ? "flex-1 lg:w-[45%] lg:flex-none lg:px-8" : "flex-1"
        }`}
      >
        {isLaterStage ? (
          <div className="mx-auto w-full max-w-[760px] space-y-6 font-ds-sans">
            {showFlowChecks ? (
              <FlowChecksStage
                paperId={paperId}
                laterStep={effectiveLaterStep}
                initialPauGrade={later?.initialPauGrade ?? null}
                initialFlagTurns={later?.initialFlagTurns ?? null}
              />
            ) : (
              <DraftingStage
                paperId={paperId}
                persist={!demoMode}
                assignmentCard={
                  later?.assignmentCard ?? {
                    title: paper.title?.trim() || "Your assignment",
                    subtitle: paper.required_length?.trim()
                      ? `Assignment · ${paper.required_length.trim()}`
                      : "Assignment",
                  }
                }
                promptType={later?.promptType ?? "mixed"}
                storyAngle={later?.storyAngle ?? storyAnswer ?? ""}
                thesis={later?.thesis ?? ""}
                lessonConcept={null}
                paragraphs={later?.paragraphs?.length ? later.paragraphs : null}
                focusSection={
                  later?.focusSection ??
                  resolveDraftFocusSection({
                    sections: later?.sections ?? EMPTY_SECTIONS,
                    drafts: later?.savedDrafts ?? EMPTY_DRAFTS,
                    resume: paper.resume,
                  })
                }
                paperStage={paper.current_stage}
                exitHref={`/app/papers/${paperId}/chat`}
                persistProgress={false}
                keepReady={false}
                savedContent={later?.savedContent}
                sectionFacts={later?.sectionFacts ?? EMPTY_FACTS}
                savedDrafts={later?.savedDrafts ?? EMPTY_DRAFTS}
                blockedCoachingExamples={EMPTY_BLOCKED}
                stageLabel="Drafting"
                hasStoredFlowAnalysis={Boolean(later?.hasStoredFlowAnalysis)}
                initialPauGrade={later?.initialPauGrade ?? null}
                sections={later?.sections ?? EMPTY_SECTIONS}
                onOpenFlowChecks={() => setFlowChecksRevealed(true)}
              />
            )}
          </div>
        ) : showCoach ? (
          <CoachingLoop
            paperId={paperId}
            stage={2}
            paperStage={effectivePaperStage}
            laterStep={effectiveLaterStep}
            memoryRecap={memoryRecap}
            initialOpeningTurn={openingTurn}
            onEnterLaterStep={(step) => setEnteredLaterStep(step)}
            assignmentPrompt={paper.assignment_prompt}
            confirmedTopic={liveRequirements?.topic.value ?? null}
            confirmedPrompt={questionOf(liveRequirements?.promptQuestion.value) || null}
            storyAnswer={storyAnswer}
            savedBeat={paper.stage_progress.filter((row) => row.stage === 5)[0]?.data ?? null}
            persist={!demoMode}
            stageProgress={paper.stage_progress.map((row) => ({
              stage: row.stage,
              status: row.status,
            }))}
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
