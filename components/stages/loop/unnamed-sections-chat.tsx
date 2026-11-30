"use client";

// SOP: coaching only. When the assignment named no sections, Pau teaches that
// in one line, then the student names the sections in their own words.
import { useState } from "react";
import { ComposerDock, PauPauGroup, StudentBubble } from "@/components/stages/stage1/chat-bubbles";
import { ChatComposer } from "@/components/stages/stage1/chat-composer";
import { UNNAMED_SECTIONS_ASK, UNNAMED_SECTIONS_RETRY, UNNAMED_SECTIONS_TEACH } from "@/lib/coaching/namedSections";

type NamedResult = { ok: true } | { ok: false };

type Props = {
  paperId: string;
  busy?: boolean;
  onNamed: (text: string) => NamedResult | Promise<NamedResult>;
};

export function UnnamedSectionsChat({ paperId, busy, onNamed }: Props) {
  const [draft, setDraft] = useState("");
  const [said, setSaid] = useState<string[]>([]);
  const [retry, setRetry] = useState(false);
  const [saving, setSaving] = useState(false);

  async function send() {
    const text = draft.trim();
    if (!text || busy || saving) return;
    setSaving(true);
    setDraft("");
    try {
      const result = await onNamed(text);
      if (result.ok) {
        setSaid((prev) => [...prev, text]);
        setRetry(false);
        return;
      }
      setDraft(text);
      setRetry(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-unnamed-sections>
      <PauPauGroup bubbles={[UNNAMED_SECTIONS_TEACH, retry ? UNNAMED_SECTIONS_RETRY : UNNAMED_SECTIONS_ASK]} />
      {said.map((text, i) => (
        <StudentBubble key={`${i}:${text}`} message={{ text, files: [], at: 0 }} />
      ))}
      {saving ? (
        <p className="mt-3 text-sm text-rw-ink" role="status">
          Saving…
        </p>
      ) : null}
      <ComposerDock>
        <ChatComposer
          paperId={paperId}
          labelledBy="unnamed-sections-label"
          value={draft}
          onChange={setDraft}
          onSend={() => void send()}
          sending={Boolean(busy) || saving}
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
