"use client";

import type { ReactNode } from "react";
import { ComposerDock, PauPauGroup, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { CoachingComposerChips } from "@/components/stages/chat/coaching-composer-chips";
import {
  MainChatThread,
  PinnedAssignmentCard,
  SectionProgressRule,
} from "@/components/stages/chat/main-chat-chrome";
import { SentenceManuscriptSlip } from "@/components/stages/chat/sentence-manuscript-slip";
import type { RealtimeCall } from "@/components/stages/loop/realtime-voice";
import type { VoiceThreadLine } from "@/lib/voice/drafting-voice-transcript";
import { PauGradeInChat, type PauGradeImproveBridge } from "@/components/stages/chat/pau-grade-in-chat";
import type { PauGradeSnapshot } from "@/lib/pau-grade/types";
import { MainChatVoiceWaveButton, VoiceCallOverlay } from "@/components/stages/chat/voice-call-overlay";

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
  voiceArchive,
  draft,
  onDraftChange,
  onSend,
  sending,
  showFlowCheck,
  onShowExample,
  onFlowCheck,
  composerBelow,
  labelledBy = "drafting-current-prompt",
  rtMode,
  voiceCall,
  onVoiceCallEnd,
  onVoiceCallType,
  voiceCallSubtitle,
  flowCheckSentence,
  showPauGrade,
  initialPauGrade,
  draftRevision,
  pauGradeImproveBridge,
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
  /** Transcript blocks from ended voice calls in this section (v4b). */
  voiceArchive?: VoiceThreadLine[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  showFlowCheck: boolean;
  onShowExample: () => void;
  onFlowCheck: () => void;
  composerBelow?: ReactNode;
  labelledBy?: string;
  rtMode?: boolean;
  voiceCall?: RealtimeCall | null;
  onVoiceCallEnd?: () => void;
  onVoiceCallType?: () => void;
  voiceCallSubtitle?: string;
  flowCheckSentence?: string | null;
  /** Paper has at least one saved student sentence — manual grade is allowed. */
  showPauGrade?: boolean;
  initialPauGrade?: { snapshot: PauGradeSnapshot; outOfDate: boolean } | null;
  /** Bumps after each saved sentence to refresh server-side outOfDate on GET. */
  draftRevision?: number;
  pauGradeImproveBridge?: PauGradeImproveBridge | null;
}) {
  const call = voiceCall ?? null;
  return (
    <div className="font-ds-sans text-ds-ink" data-drafting-main-chat>
      {call && onVoiceCallEnd && onVoiceCallType ? (
        <VoiceCallOverlay
          call={call}
          title="Talking with Pau"
          subtitle={voiceCallSubtitle ?? `${sectionTitle} · ${progressIndex + 1} of ${progressTotal}`}
          flowSentence={flowCheckSentence}
          onEnd={onVoiceCallEnd}
          onType={onVoiceCallType}
        />
      ) : null}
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
        {voiceArchive?.length ? (
          <div className="space-y-3" data-voice-conversation-block>
            <p
              className="text-center font-ds-sans text-[11px] font-semibold uppercase tracking-wider text-ds-muted"
              data-voice-conversation
            >
              Voice conversation
            </p>
            {voiceArchive.map((line, i) =>
              line.who === "pau" ? (
                <PauPauGroup key={`v-pau-${i}`} bubbles={[line.text]} />
              ) : (
                <StudentBubble key={`v-you-${i}`} message={{ text: line.text, files: [], at: 0 }} />
              ),
            )}
          </div>
        ) : null}
        {currentPrompt ? (
          <PauPauGroup bubbles={[currentPrompt]} headingId={labelledBy} headingIndex={0} currentQuestion live />
        ) : null}
        {showPauGrade ? (
          <PauGradeInChat
            paperId={paperId}
            enabled={showPauGrade}
            initialGrade={initialPauGrade}
            draftRevision={draftRevision}
            improveBridge={pauGradeImproveBridge}
          />
        ) : null}
      </MainChatThread>
      <ComposerDock>
        <CoachingComposerChips
          onShowExample={onShowExample}
          showFlowCheck={showFlowCheck}
          onFlowCheck={onFlowCheck}
        />
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <ChatComposer
              paperId={paperId}
              labelledBy={labelledBy}
              value={draft}
              onChange={onDraftChange}
              onSend={onSend}
              placeholder="Write your next sentence"
              sending={sending}
              minRows={1}
              dictationWithRealtime={Boolean(rtMode)}
            />
          </div>
          {rtMode && call ? <MainChatVoiceWaveButton call={call} disabled={sending} /> : null}
        </div>
        {composerBelow}
      </ComposerDock>
    </div>
  );
}