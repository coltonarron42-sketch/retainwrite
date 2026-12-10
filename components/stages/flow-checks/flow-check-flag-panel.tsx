"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PauPauGroup, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { MainChatVoiceWaveButton, VoiceCallOverlay } from "@/components/stages/chat/voice-call-overlay";
import { useRealtimeCall, useRealtimeFlag } from "@/components/stages/loop/realtime-voice";
import { shouldRenderCitationArticleSearchPanel } from "@/lib/flow-checks/progress";
import {
  archiveFlowCheckVoiceCall,
  flowCheckRecommendationText,
  flowCheckVoiceBoot,
  flowCheckVoiceScreenText,
  mergeFlowCheckVoiceArchive,
  readFlowCheckVoiceArchive,
  writeFlowCheckVoiceArchive,
  type FlowCheckFlagVoiceContext,
} from "@/lib/voice/flow-check-voice";
import type { VoiceThreadLine } from "@/lib/voice/drafting-voice-transcript";

type FlagView = {
  id: string;
  type: string;
  reason: string;
  suggestion: string | null;
  structureNote: string | null;
  leadIn: string | null;
  exampleSentence: string | null;
  exampleProtected: boolean;
  sectionKey: string;
  sectionTitle: string;
  articleSearchOffered?: boolean;
  context: { prev?: string; current: string; next?: string };
};

export function FlowCheckFlagPanel({
  paperId,
  flag,
  draft,
  onDraftChange,
  error,
  onFix,
  onSkip,
  onFindArticles,
  articleLoading,
  articleMessage,
  articleResults,
  children,
}: {
  paperId: string;
  flag: FlagView;
  draft: string;
  onDraftChange: (value: string) => void;
  error: string | null;
  onFix: () => void;
  onSkip: () => void;
  onFindArticles: () => void;
  articleLoading: boolean;
  articleMessage: string | null;
  articleResults: { title: string; url: string; why: string; citeHint: string }[];
  children?: ReactNode;
}) {
  const draftRef = useRef(draft);
  const recoRef = useRef("");
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const voiceCtx: FlowCheckFlagVoiceContext = {
    id: flag.id,
    sectionTitle: flag.sectionTitle,
    reason: flag.reason,
    suggestion: flag.suggestion,
    structureNote: flag.structureNote,
    leadIn: flag.leadIn,
    currentSentence: flag.context.current,
  };

  const rtFlag = useRealtimeFlag(paperId);
  const rtMode = rtFlag === true;
  const [voiceArchive, setVoiceArchive] = useState<VoiceThreadLine[]>([]);

  useEffect(() => {
    setVoiceArchive(readFlowCheckVoiceArchive(paperId, flag.id));
  }, [paperId, flag.id]);

  const recommendation = flowCheckRecommendationText(voiceCtx);
  useEffect(() => {
    recoRef.current = recommendation;
  }, [recommendation]);

  const rt = useRealtimeCall({
    paperId,
    flowCheckBoot: () => flowCheckVoiceBoot(voiceCtx),
    saveNote: async (spoken, kind) => {
      const screen = flowCheckVoiceScreenText(voiceCtx);
      if (kind === "submit") {
        return { ok: true, result: "in_box", screen };
      }
      const t = spoken.trim();
      if (!t) return { ok: false, result: "empty" };
      onDraftChange(draftRef.current.trim() ? `${draftRef.current.trim()} ${t}` : t);
      return { ok: true, result: "in_box", screen };
    },
    welcome: () => ({ welcome: false, index: 0 }),
  });

  const archiveVoiceCall = useCallback(() => {
    const snap = [...rt.live];
    const block = archiveFlowCheckVoiceCall(paperId, flag.id, snap, draftRef.current);
    rt.stop();
    if (!block.length) return;
    setVoiceArchive((prev) => {
      const next = mergeFlowCheckVoiceArchive(prev, block);
      writeFlowCheckVoiceArchive(paperId, flag.id, next);
      return next;
    });
  }, [flag.id, paperId, rt]);

  const screenText = flowCheckVoiceScreenText(voiceCtx);
  const rtScreenKey = `${flag.id}:${recommendation}:${rt.on ? 1 : 0}`;
  useEffect(() => {
    if (!rt.on || !rtMode) return;
    rt.setScreen(screenText, [], false, recommendation);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per flag / recommendation
  }, [rtScreenKey, rtMode, screenText, recommendation]);

  return (
    <section className="space-y-4" data-flow-flag>
      <VoiceCallOverlay
        call={rt}
        title="Talking with Pau"
        subtitle={`Flow check · ${flag.sectionTitle}`}
        flowSentence={flag.context.current}
        onEnd={archiveVoiceCall}
        onType={archiveVoiceCall}
      />
      <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{flag.sectionTitle}</p>
      <p className="text-ds-ink" data-flow-recommendation>
        {flag.reason}
      </p>
      {flag.structureNote ? (
        <p className="text-sm text-ds-muted" data-flow-structure>
          {flag.structureNote}
        </p>
      ) : null}
      {flag.leadIn ? <p className="text-sm text-ds-muted">{flag.leadIn}</p> : null}
      {flag.exampleSentence ? (
        <p
          className={`text-sm text-ds-muted ${flag.exampleProtected ? "select-none" : ""}`}
          data-flow-example
          data-flow-example-protected={flag.exampleProtected ? "true" : undefined}
          onCopy={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onCut={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
          onContextMenu={flag.exampleProtected ? (event) => event.preventDefault() : undefined}
        >
          {flag.exampleSentence}
        </p>
      ) : null}
      <div className="space-y-2 rounded-lg border border-ds-border bg-ds-surface px-4 py-3 text-[15px] leading-[1.6]" data-flow-context>
        {flag.context.prev ? <p className="text-ds-muted">{flag.context.prev}</p> : null}
        <p className="font-medium text-ds-ink" data-flow-flagged-sentence>
          {flag.context.current}
        </p>
        {flag.context.next ? <p className="text-ds-muted">{flag.context.next}</p> : null}
      </div>
      {voiceArchive.length ? (
        <div className="space-y-3" data-flow-voice-conversation>
          <p className="text-center font-ds-sans text-[11px] font-semibold uppercase tracking-wider text-ds-muted" data-voice-conversation>
            Voice conversation
          </p>
          {voiceArchive.map((line, i) =>
            line.who === "pau" ? (
              <PauPauGroup key={`fv-pau-${i}`} bubbles={[line.text]} />
            ) : (
              <StudentBubble key={`fv-you-${i}`} message={{ text: line.text, files: [], at: 0 }} />
            ),
          )}
        </div>
      ) : null}
      <label className="block text-sm font-medium text-ds-ink">
        Your revision
        <Textarea
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          className="mt-2"
          rows={3}
          data-flow-edit
        />
      </label>
      {rtMode ? (
        <div className="flex justify-end" data-flow-voice-call-launch>
          <MainChatVoiceWaveButton call={rt} />
        </div>
      ) : null}
      {shouldRenderCitationArticleSearchPanel(flag) ? (
        <div className="rounded-lg border border-ds-border bg-ds-surface px-4 py-3">
          <p className="font-medium text-ds-ink">Find a scholarly article</p>
          <p className="mt-1 text-sm text-ds-muted">
            {flag.type === "citation_count"
              ? "I can search for real articles related to your paper topic. You still choose what to cite and write every sentence."
              : "I can search for real articles related to your sentence. You still write the citation and the wording."}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              data-flow-citation-search
              disabled={articleLoading}
              onClick={onFindArticles}
            >
              {articleLoading ? "Searching…" : "Yes — find articles"}
            </Button>
          </div>
          {articleMessage ? <p className="mt-3 text-sm text-ds-ink">{articleMessage}</p> : null}
          {articleResults.length ? (
            <ul className="mt-3 space-y-3 text-sm" data-flow-citation-articles>
              {articleResults.map((row) => (
                <li key={row.url} className="rounded-md border border-ds-border px-3 py-2">
                  <a href={row.url} target="_blank" rel="noreferrer" className="font-medium text-ds-ink underline">
                    {row.title}
                  </a>
                  {row.why.trim() ? <p className="mt-1 text-ds-muted">{row.why}</p> : null}
                  <p className="mt-1 text-ds-muted">
                    Cite hint: <span className="text-ds-ink">{row.citeHint}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          {articleMessage && !articleResults.length && !articleLoading ? (
            <p className="mt-2 text-sm text-ds-muted" data-flow-citation-empty>
              No linked articles passed the source check.
            </p>
          ) : null}
          {articleResults.length ? (
            <p className="mt-3 text-sm text-ds-muted">Which one might support your sentence, if any?</p>
          ) : null}
        </div>
      ) : null}
      {children}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="button" data-flow-fix onClick={onFix}>
          Fix
        </Button>
        <Button type="button" variant="outline" data-flow-skip onClick={onSkip}>
          Skip / Continue anyway
        </Button>
      </div>
    </section>
  );
}