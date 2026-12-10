"use client";

import type { ReactNode } from "react";
import { ComposerDock, PauPauGroup } from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { CoachingComposerChips } from "@/components/stages/chat/coaching-composer-chips";
import {
  MainChatThread,
  PinnedAssignmentCard,
  SectionProgressRule,
} from "@/components/stages/chat/main-chat-chrome";
import { SentenceManuscriptSlip } from "@/components/stages/chat/sentence-manuscript-slip";

export function DraftingMainChat({
  paperId,
  sectionTitle,
  progressIndex,
  progressTotal,
  assignmentTitle,
  assignmentSubtitle,
  priorPauLines,
  currentPrompt,
  savedSentences,
  draft,
  onDraftChange,
  onSend,
  sending,
  showFlowCheck,
  onShowExample,
  onFlowCheck,
  composerBelow,
  labelledBy = "drafting-current-prompt",
}: {
  paperId: string;
  sectionTitle: string;
  progressIndex: number;
  progressTotal: number;
  assignmentTitle: string;
  assignmentSubtitle: string;
  /** Earlier Pau lines in this section (not highlighted). */
  priorPauLines: string[];
  currentPrompt: string;
  savedSentences: string[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  showFlowCheck: boolean;
  onShowExample: () => void;
  onFlowCheck: () => void;
  composerBelow?: ReactNode;
  labelledBy?: string;
}) {
  return (
    <div className="font-ds-sans text-ds-ink" data-drafting-main-chat>
      <div className="space-y-2">
        <SectionProgressRule total={progressTotal} currentIndex={progressIndex} partialNext />
        <PinnedAssignmentCard title={assignmentTitle} subtitle={assignmentSubtitle} />
      </div>
      <MainChatThread>
        {priorPauLines.map((line, i) => (
          <PauPauGroup key={`prior-${i}`} bubbles={[line]} />
        ))}
        {savedSentences.map((sentence, i) => (
          <SentenceManuscriptSlip key={`${i}-${sentence.slice(0, 24)}`} sectionTitle={sectionTitle} sentence={sentence} />
        ))}
        {currentPrompt ? (
          <PauPauGroup bubbles={[currentPrompt]} headingId={labelledBy} headingIndex={0} currentQuestion live />
        ) : null}
      </MainChatThread>
      <ComposerDock>
        <CoachingComposerChips
          onShowExample={onShowExample}
          showFlowCheck={showFlowCheck}
          onFlowCheck={onFlowCheck}
        />
        <ChatComposer
          paperId={paperId}
          labelledBy={labelledBy}
          value={draft}
          onChange={onDraftChange}
          onSend={onSend}
          placeholder="Write your next sentence"
          sending={sending}
          minRows={1}
        />
        {composerBelow}
      </ComposerDock>
    </div>
  );
}