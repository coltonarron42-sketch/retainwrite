"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { writeLocalDraft } from "@/lib/papers/local-draft";
import { isCoachingPastePersistError, persistFieldResult } from "@/lib/papers/persist";
import { onSignedOut, signedOut } from "@/lib/session/signedOut";
import { DRAFT_SAVE_DELAY_MS, type ResumePointer } from "@/lib/papers/resume";

export type SaveStatusValue = "idle" | "saving" | "saved";

/** A page hide saves typed text that has not been stored yet. An unchanged box writes nothing. */
export function draftFlushNeeded(
  current: { enabled: boolean; fieldKey: string; text: string },
  baseline: { fieldKey: string; text: string },
  isSignedOut: boolean,
): boolean {
  if (!current.enabled || isSignedOut) return false;
  if (baseline.fieldKey === current.fieldKey && baseline.text === current.text) return false;
  return true;
}

/** Save in-progress text after typing pauses. Does not block the field. */
export function useDraftSave(input: {
  paperId: string;
  fieldKey: string;
  text: string;
  enabled: boolean;
  resume?: ResumePointer;
  /** Also keep a same-browser copy on every change (instant reload restore). */
  localCopy?: boolean;
  /** When false, skip autosave (e.g. pasted coaching example). */
  allowPersist?: (text: string) => boolean;
  onPersistBlocked?: () => void;
}): SaveStatusValue {
  const [status, setStatusRaw] = useState<SaveStatusValue>("idle");
  // QA 3:51 (React #185): this runs on every keystroke. A same-value set still queues a render
  // after each typed commit, and fast typing (50+ keys during a reply) tripped React's update-depth
  // limit and dropped keystrokes. Only real changes set state.
  const statusRef = useRef<SaveStatusValue>("idle");
  const setStatus = useCallback((next: SaveStatusValue) => {
    if (statusRef.current === next) return;
    statusRef.current = next;
    setStatusRaw(next);
  }, []);
  // Text already known for this field (loaded, prefilled, or saved). Moving
  // between questions changes the field and the text together, so that is a
  // new baseline, not an edit; only real changes against it are saved.
  const baseline = useRef({ fieldKey: input.fieldKey, text: input.text });

  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  });

  useEffect(() => {
    if (!input.enabled || signedOut()) return;
    if (baseline.current.fieldKey !== input.fieldKey) {
      baseline.current = { fieldKey: input.fieldKey, text: input.text };
      setStatus("idle");
      return;
    }
    if (baseline.current.text === input.text) return;
    if (input.localCopy) writeLocalDraft(input.paperId, input.fieldKey, input.text);
    // Only say "Saving…" while the request is in flight. During the typing
    // pause the text is not saved yet, so drop a stale "Saved" instead.
    setStatus("idle");
    const timer = window.setTimeout(() => {
      const current = latest.current;
      if (current.allowPersist && !current.allowPersist(current.text)) {
        current.onPersistBlocked?.();
        setStatus("idle");
        return;
      }
      setStatus("saving");
      void persistFieldResult(current.paperId, {
        fieldKey: current.fieldKey,
        text: current.text,
        submitted: false,
        resume: current.resume,
      }).then((result) => {
        if (!result.ok) {
          if (isCoachingPastePersistError(result.error)) current.onPersistBlocked?.();
          setStatus("idle");
          return;
        }
        baseline.current = { fieldKey: current.fieldKey, text: current.text };
        setStatus("saved");
      });
    }, DRAFT_SAVE_DELAY_MS);
    const off = onSignedOut(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, [input.enabled, input.fieldKey, input.paperId, input.text, input.localCopy]);

  useEffect(() => {
    function flush() {
      const current = latest.current;
      if (!draftFlushNeeded(current, baseline.current, signedOut())) return;
      if (current.allowPersist && !current.allowPersist(current.text)) {
        current.onPersistBlocked?.();
        return;
      }
      setStatus("saving");
      void persistFieldResult(current.paperId, {
        fieldKey: current.fieldKey,
        text: current.text,
        submitted: false,
        resume: current.resume,
      }).then((result) => {
        if (!result.ok) {
          if (isCoachingPastePersistError(result.error)) current.onPersistBlocked?.();
          setStatus("idle");
          return;
        }
        setStatus("saved");
      });
    }
    function onHide() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  return status;
}
