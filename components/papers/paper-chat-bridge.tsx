"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AssignmentIntake } from "@/components/stages/stage1/assignment-intake";
import { CoachingLoop } from "@/components/stages/loop/coaching-loop";
import { SkeletonDock } from "@/components/skeleton/skeleton-dock";
import { Button } from "@/components/ui/button";
import type { AssignmentRequirements } from "@/lib/assignment/schema";
import { questionOf } from "@/lib/copy/sentences";
import { getDemoPaper, type DemoPaper } from "@/lib/demo/store";
import { needsTitlePage } from "@/lib/skeleton/sections";

type Props = {
  paperId: string;
  demoMode?: boolean;
  openCoach?: boolean;
  initialPaper?: DemoPaper | null;
  initialRequirements?: AssignmentRequirements | null;
  initialRawText?: string;
  storyAnswer?: string | null;
};

export function PaperChatBridge({
  paperId,
  demoMode = false,
  openCoach = false,
  initialPaper = null,
  initialRequirements = null,
  initialRawText = "",
  storyAnswer = null,
}: Props) {
  const [paper, setPaper] = useState<DemoPaper | null | undefined>(undefined);

  useEffect(() => {
    if (initialPaper) {
      setPaper(initialPaper);
      return;
    }
    setPaper(demoMode ? (getDemoPaper(paperId) ?? null) : null);
  }, [paperId, demoMode, initialPaper]);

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

  const showCoach = openCoach || paper.current_stage >= 2;
  const activeStage = showCoach ? 2 : 1;

  return (
    <div className="flex min-h-[70vh] flex-1 flex-col">
      <div className="min-w-0 flex-1 px-6 pb-12 pt-2 md:px-16">
        {showCoach ? (
          <CoachingLoop
            paperId={paperId}
            stage={2}
            paperStage={paper.current_stage}
            assignmentPrompt={paper.assignment_prompt}
            confirmedTopic={initialRequirements?.topic.value ?? null}
            confirmedPrompt={questionOf(initialRequirements?.promptQuestion.value) || null}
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
              initialRequirements={initialRequirements}
              initialRawText={initialRawText}
            />
          </div>
        )}
      </div>
      <SkeletonDock
        paperId={paperId}
        stage={activeStage}
        paperStage={paper.current_stage}
        demoMode={demoMode}
        titlePage={needsTitlePage({
          formattingRules: initialRequirements?.formattingRules.value ?? null,
          citationStyle: initialRequirements?.citationStyle.value ?? null,
          text: initialRawText,
        })}
      />
    </div>
  );
}
