"use client";

// SOP: coaching only. When the assignment named no sections, Pau teaches that
// in one line, then the student names the sections in their own words.
import { useState } from "react";
import { ComposerDock, PauPauGroup, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { UNNAMED_SECTIONS_ASK, UNNAMED_SECTIONS_RETRY, UNNAMED_SECTIONS_TEACH } from "@/lib/coaching/namedSections";

type Props = {
  paperId: string;
  busy?: boolean;
  onNamed: (text: string) => { ok: true } | { ok: false };
};

export function UnnamedSectionsChat({ paperId, busy, onNamed }: Props) {
  const [draft, setDraft] = useState("");
  const [said, setSaid] = useState<string[]>([]);
  const [retry, setRetry] = useState(false);

  function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    const result = onNamed(text);
    if (result.ok) {
      setSaid((prev) => [...prev, text]);
      return;
    }
    setSaid((prev) => [...prev, text]);
    setRetry(true);
  }

  return (
    <div data-unnamed-sections>
      <PauPauGroup bubbles={[UNNAMED_SECTIONS_TEACH, retry ? UNNAMED_SECTIONS_RETRY : UNNAMED_SECTIONS_ASK]} />
      {said.map((text, i) => (
        <StudentBubble key={`${i}:${text}`} message={{ text, files: [], at: 0 }} />
      ))}
      <ComposerDock>
        <ChatComposer
          paperId={paperId}
          labelledBy="unnamed-sections-label"
          value={draft}
          onChange={setDraft}
          onSend={send}
          sending={Boolean(busy)}
          minRows={1}
          placeholder="Name the sections, in your own words"
        />
      </ComposerDock>
      <span id="unnamed-sections-label" className="sr-only">
        Name the sections of the paper
      </span>
    </div>
  );
}
