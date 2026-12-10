"use client";

import { useRef, useState } from "react";
import { ManuscriptSlip } from "@/components/skeleton/manuscript-slip";
import { ComposerDock, PauPauGroup, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { DsButton } from "@/components/ui/ds-button";
import { replaceSectionSentence } from "@/lib/flow-checks/fix";
import { fetchPauAnswer, statusKindFor } from "@/lib/coach/pau-stream-client";
import { dropInventedClaims } from "@/lib/coach/answer";
import { oneQuip } from "@/lib/coach/quips";
import { sectionContentKey } from "@/lib/papers/draft-box";
import { persistField } from "@/lib/papers/persist";
import { savedSectionText } from "@/lib/papers/student-paper";
import {
  clearSkeletonPauHandoff,
  type SkeletonPauHandoff,
} from "@/lib/skeleton/pau-handoff";
import { skeletonPauHandoffCoachRequest } from "@/lib/skeleton/pau-handoff-coach";
import { readsAsFullReplacementSentence, SENTENCE_REPLACE_CONFIRM } from "@/lib/skeleton/replacement-sentence";

const OPEN_ASK = "How can I help with this sentence?";

type Turn = { who: "pau" | "you"; text: string };

export function SkeletonPauHandoffChat({
  paperId,
  stage,
  handoff,
  onReplaced,
}: {
  paperId: string;
  stage: number;
  handoff: SkeletonPauHandoff;
  onReplaced?: (nextProse: string) => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([{ who: "pau", text: OPEN_ASK }]);
  const [draft, setDraft] = useState(handoff.composerSeed);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pendingReplace, setPendingReplace] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function coachReply(message: string): Promise<string[]> {
    const focused = skeletonPauHandoffCoachRequest(handoff, message);
    const d = await fetchPauAnswer(
      `/api/papers/${paperId}/coach/answer`,
      {
        mode: "answer",
        stage: stage === 3 ? 3 : 2,
        ...focused,
      },
      { kind: statusKindFor("answer"), idleMs: 22_000, maxMs: 55_000, onStatus: (line) => setStatus(line) },
    );
    setStatus(null);
    if (!d?.paras?.length) return ["Tell me what you want to change, and you'll write the new sentence yourself."];
    return d.paras.map((p) => dropInventedClaims(oneQuip(p))).filter(Boolean);
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy || inFlight.current || pendingReplace) return;
    inFlight.current = true;
    setBusy(true);
    setDraft("");
    setTurns((prev) => [...prev, { who: "you", text }]);
    try {
      if (readsAsFullReplacementSentence(text)) {
        setPendingReplace(text);
        setTurns((prev) => [...prev, { who: "pau", text: SENTENCE_REPLACE_CONFIRM }]);
        return;
      }
      const paras = await coachReply(text);
      setTurns((prev) => [...prev, ...paras.map((p) => ({ who: "pau" as const, text: p }))]);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function confirmReplace(yes: boolean) {
    if (!pendingReplace) return;
    const candidate = pendingReplace;
    setPendingReplace(null);
    if (!yes) {
      setTurns((prev) => [...prev, { who: "pau", text: "Okay — your sentence in the paper stays as it is." }]);
      return;
    }
    setBusy(true);
    const prior = savedSectionText(handoff.sectionProse);
    const next = replaceSectionSentence(prior, handoff.sentenceIndex, candidate);
    const ok = await persistField(paperId, {
      fieldKey: sectionContentKey(handoff.sectionKey),
      text: next,
      submitted: true,
    });
    setBusy(false);
    if (!ok) {
      setTurns((prev) => [...prev, { who: "pau", text: "I couldn't save that. Try again or edit it in the Skeleton." }]);
      return;
    }
    clearSkeletonPauHandoff(paperId);
    onReplaced?.(next);
  }

  return (
    <div className="font-ds-sans text-ds-ink" data-skeleton-pau-handoff-chat>
      <div className="space-y-4 pb-32">
        {turns.map((turn, index) =>
          turn.who === "you" ? (
            <StudentBubble key={`you-${index}`} message={{ text: turn.text, files: [], at: index }} />
          ) : (
            <PauPauGroup key={`pau-${index}`} bubbles={[turn.text]} showName={index === 0} />
          ),
        )}
        {pendingReplace ? (
          <div role="group" aria-label={SENTENCE_REPLACE_CONFIRM} className="flex flex-wrap gap-2" data-sentence-replace-confirm>
            <DsButton type="button" size="sm" data-sentence-replace-yes onClick={() => void confirmReplace(true)}>
              Yes
            </DsButton>
            <DsButton type="button" size="sm" variant="secondary" data-sentence-replace-not-yet onClick={() => void confirmReplace(false)}>
              Not yet
            </DsButton>
          </div>
        ) : null}
        {status ? (
          <p className="text-[13px] text-ds-muted" role="status">
            {status}
          </p>
        ) : null}
      </div>
      <ComposerDock>
        <ManuscriptSlip handoff={handoff} onDismiss={() => clearSkeletonPauHandoff(paperId)} />
        <div data-skeleton-pau-composer>
          <ChatComposer
            paperId={paperId}
            labelledBy="skeleton-pau-composer"
            value={draft}
            onChange={setDraft}
            onSend={() => void send()}
            placeholder="Rewrite this sentence or ask Pau"
            sending={busy}
            minRows={1}
          />
        </div>
      </ComposerDock>
    </div>
  );
}