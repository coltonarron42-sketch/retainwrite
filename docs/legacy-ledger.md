# Legacy ledger

Every file the Dec 12, 2026 keep list (`strip-keep-list-2026-12-12.md`) marked A (restore), C (unsure), or an A/C test, that still exists after the narrow strip (PR for `strip/legacy-gates-narrow`). B files were deleted by that strip and are not listed.

Class `bridge` = kept by the narrow strip only so a signed-in student can still start and continue a paper (the B route /stage/[n] and stage-shell were the only chat mount; the B routes assignment/confirm and intake/complete held the only server save for intake). They are restored with their gate logic removed and must be REWRITTEN or DELETED as the continuous-chat replacement lands.

Rules:
- Status starts as PENDING. Every phase PR that touches a file in this table updates its row to DELETED, REWRITTEN, KEPT, or KEPT-BRIDGE, with a one-line purpose in the continuous-chat + living-Skeleton model.
- A PR that touches a ledger file without updating its row does not merge.
- `tests/unit/legacy-guard.test.ts` reads this table: a path on its legacy-copy debt list must stay PENDING here until the old copy is gone, and only KEPT or KEPT-BRIDGE rows (with a reason) may be allowlisted.
- The build is done only when this table has zero PENDING rows and the morning stage-model audit prompt, rerun verbatim, shows zero conflicts.


**North Star check (Dec 14, 2026):** rows are judged against [docs/north-star.md](north-star.md). A row is DELETED or REWRITTEN only when the North Star conflict is gone (scripted replies, canned declines, stage or lock text Pau or the student receives), not just when stage words are removed.

| Path | Class | Status | Purpose |
| --- | --- | --- | --- |
| `app/api/ai-checker/claim/route.ts` | A | PENDING |  |
| `app/api/cron/hidden-draft-purge/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/assignment/confirm/route.ts` | bridge | DELETED | Superseded intake confirm bridge route deleted after intake/complete owns assignment and paper saves. |
| `app/api/papers/[paperId]/assignment/followup/route.ts` | C | DELETED | Dead intake follow-up check route deleted after v3 intake bypasses follow-up confirmation screens. |
| `app/api/papers/[paperId]/assignment/parse/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/assignment/reply/route.ts` | C | DELETED | Dead assignment reply stub deleted with zero callers. |
| `app/api/papers/[paperId]/autosave/route.ts` | A | REWRITTEN | Autosave route reserving shared_document and conversation_memory keys while keeping mirroring and hotfix resume guards. |
| `app/api/papers/[paperId]/coach/answer/route.ts` | A | REWRITTEN | Coach Q&A route: continuous turns run Pau's reply and a separate Skeleton bookkeeping call in parallel through `runContinuousTurn`; no reply shaping, repeat guard or scripted fallback; a model failure retries once then shows a short honest error. #452: Pau's input comes from `replyInputFor`, so the transcript and the last field are the student's newest message; the address follows her to the next section. #454: a write request and its decline in the continuous chat are saved with the other turns. #456: the progress it hands Pau names the student's own "done" as their statement (`studentSaidDone`), beside the section's real state. #456 second pass: the section Pau is told about is the one the student names, via `sectionInFocusFor`. Reply split: Pau's reply goes through the plain-text `grokChatText`, with no response schema; only the bookkeeping call has a schema. #460/streaming: the bookkeeping call now runs after Pau's reply and reads the same conversation and progress plus her final words (`captureInputFor`, `pau_reply`); on a streaming request her words go out as `delta` lines (then `reset` / `reply` / `done`), except on a write request or a ghost-copy check. #462/#463: a chat reply is final as streamed (`pauParasFromText` formats only; the sentence-dropping cleanup, grounding relabel and domain respacing no longer touch it, and a thesis-for-them sentence now makes her answer again); saved turns keep paragraph breaks; the bookkeeping call can add notes but never retires, removes or rewrites one. #465: every coach model call carries the paper id (`x-grok-conv-id`) so turns reach the same model server, the reply input lists what changes least first, the `reply` line carries `activeSectionId` so the page address follows the section when her words are final, and the log has `prepMs` / `firstTextMs`. #466/#467: with a ghost script, her reply streams sentence by sentence through `createStreamGate`, each sentence sent only after the text so far passes the same copy check and states no thesis for them (what fails is never sent; the redo resets); the role prompt tells her what the app saves and the bookkeeping prompt does not place a line she hands back. #466: the NDJSON stream is sent with no CDN compression or transform, so lines reach the browser as written; the browser reports its first-text time on the next turn. #467: the bookkeeping call starts beside the reply and the saved Skeleton is sent as a `document` event as soon as it is ready. #470: an unclear line is kept as an idea note. #472: the bookkeeping call runs after her reply and reads her final words again so a line lands in the section she means; its result is saved and sent as the `document` event the moment it is ready. #470: a note update that saves no text of its own no longer stands in for the line. A2: a write-it-for-me request goes to the model so she declines in her own words (paste and thesis checks still redo a reply that hands over paper text); only the Flow Check flag Ask box keeps its fixed line. #470: every saved or skipped line logs its decision and reason (`[capture]`), and a short plain line is kept as an idea note. #474: the turn log lists why any shown words were cleared. #475: Pau sees what the app saved from the student's recent messages beside the Skeleton. P3: one idea is saved in one section. #480: a reply that offers a quoted paste-ready claim about the student's topic makes her answer again, and the stream gate holds it back until then. #475: a resend ask is answered again when the draft does not give back the earlier content, and the capture never saves the ask as a note. |
| `app/api/papers/[paperId]/coach/fit/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/coaching-examples/route.ts` | C | REWRITTEN | Coaching-examples route returning empty list after blocklist removal. |
| `app/api/papers/[paperId]/document/route.ts` | A | REWRITTEN | Shared document GET/PATCH route validating optional per-op opIds and per-note idea/direction tone, forwarding them to the store, and returning duplicate:true on idempotent retries. |
| `app/api/papers/[paperId]/draft/citation-coach/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/draft/readback/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/export/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/advance/route.ts` | C | REWRITTEN | Flow Check advance route applying fixes via authoritative slot replacement, mirroring exact sentences to the shared document, and re-attaching citation coaching so cleared citation flags drop. |
| `app/api/papers/[paperId]/flow-checks/citation-articles/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/formatting/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/open/route.ts` | C | REWRITTEN | Flow Check open route computing per-sentence hashes, reusing persisted flags cleanly, scoping incremental rechecks to changed sentences, and re-attaching citation coaching before progress reconciliation. |
| `app/api/papers/[paperId]/hidden-draft/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/answers/route.ts` | C | DELETED | Dead Stage 1 answers route deleted after assignment-intake.tsx and history-drawer.tsx drop it. |
| `app/api/papers/[paperId]/intake/brief/route.ts` | C | DELETED | Dead Stage 1 brief/readback route deleted after assignment-intake.tsx and coaching-loop.tsx drop it. |
| `app/api/papers/[paperId]/intake/complete/route.ts` | bridge | REWRITTEN | Server auto-start intake handoff persisting assignment, paper metadata, initial Skeleton outline with Pau actor, opening coaching turn, and conversation memory. |
| `app/api/papers/[paperId]/intake/next-question/route.ts` | C | DELETED | Dead scripted Stage 1 next-question route deleted after continuous chat replaces Stage 1 scripts. |
| `app/api/papers/[paperId]/intake/spark/route.ts` | C | DELETED | Dead scripted Stage 1 spark route deleted (zero live callers). |
| `app/api/papers/[paperId]/intake/story-options/route.ts` | C | DELETED | Dead scripted intake story-options route deleted (zero live callers). |
| `app/api/papers/[paperId]/intake/story-pick/route.ts` | C | DELETED | Dead scripted intake story-pick route deleted (zero live callers). |
| `app/api/papers/[paperId]/pau-grade/deliverable/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/pau-grade/hand-export/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/pau-grade/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/section-job/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/skeleton/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/stance/relevance/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/stance/search-term/route.ts` | C | PENDING |  |
| `app/api/papers/route.ts` | A | PENDING |  |
| `app/api/stripe/webhook/route.ts` | A | PENDING |  |
| `app/api/voice/realtime/route.ts` | A | PENDING |  |
| `app/app/papers/[paperId]/chat/page.tsx` | bridge | KEPT-BRIDGE | Chat entry route eliminating duplicate DB loads, using resolveDraftFocusSection, and passing SSR memoryRecap and initialFlagTurns. |
| `app/app/papers/[paperId]/page.tsx` | A | REWRITTEN | Paper home resolving real later step and status via paperLaterStep and paperListLaterStatus with New paper fallback title. |
| `components/ai-checker/ai-checker-grade-result.tsx` | A | PENDING |  |
| `components/app/dashboard.tsx` | A | KEPT | Papers dashboard showing real later-step labels, action copy via paperLaterStep/paperListLaterStatus, New paper fallback title, and neutral empty-state copy without stage labels. |
| `components/app/new-paper-flow.tsx` | A | KEPT | New paper flow routing to /app/papers/[paperId]/chat. |
| `components/billing/checkout-options.tsx` | A | KEPT | Checkout return link updated to /app/papers/[paperId]/chat. |
| `components/chat/history-drawer.tsx` | bridge | KEPT-BRIDGE | Neutral past-chat drawer with Earlier heading, autosave-only load (dead /intake/answers fallback removed), and null-rendering ChatToolsBar export preserved for chat bridge. |
| `components/checker/checker-tool.tsx` | C | DELETED | Dead standalone checker UI deleted (zero live callers, zero tests). |
| `components/coaching/lead-batch.tsx` | C | KEPT | Research lead batch UI with updated neutral copy imports. |
| `components/coaching/memory-triggers.tsx` | C | DELETED | Dead legacy memory-triggers UI deleted (zero live callers, zero tests). |
| `components/coaching/source-summary-card.tsx` | C | KEPT | Source summary card with updated neutral copy imports. |
| `components/coaching/teach-card.tsx` | C | DELETED | Dead legacy teach-card UI deleted (zero live callers, zero tests). |
| `components/coaching/voice-note.tsx` | C | PENDING |  |
| `components/marketing/how-it-works.tsx` | C | PENDING |  |
| `components/papers/export-actions.tsx` | A | PENDING | Paper export controls with dead flow-offer removed (import fix only, debt remains). |
| `components/papers/hand-graded-export-actions.tsx` | A | PENDING |  |
| `components/papers/paper-chat-bridge.tsx` | bridge | REWRITTEN | Unified continuous-chat bridge mounting ContinuousCoachChat for exploration and drafting, forwarding focusSection and initialConversationTurns, syncing B3 updates, and handing off cleanly to FlowChecksStage. |
| `components/papers/paper-home.tsx` | A | REWRITTEN | Paper overview with unified later-step button copy, continue-drafting link, inline section view, New paper fallback, and stage-free empty state. |
| `components/skeleton/living-skeleton-views.tsx` | A | DELETED | Legacy dark SkeletonOverlay section views deleted after v3 workspace replacement. |
| `components/skeleton/skeleton-dock.tsx` | A | REWRITTEN | v3 Floating Skeleton dock with legacy dark SkeletonOverlay removed and isPaperPastDrafting imported from sections.ts. |
| `components/skeleton/skeleton-hand-edit.tsx` | A | DELETED | Superseded modal sentence editor deleted after v3 SkeletonSectionEditor replacement. |
| `components/stages/chat-log.tsx` | C | DELETED | Duplicate "Conversation with Pau" log UI and Copy links deleted. |
| `components/stages/chat/drafting-main-chat.tsx` | A | REWRITTEN | Drafting chat wrapper with deleted composer chips and slip removed. |
| `components/stages/chat/main-chat-chrome.tsx` | A | REWRITTEN | Chat thread chrome reused by ContinuousCoachChat with legacy 1-of-4 SessionSectionPill counter deleted. |
| `components/stages/chat/pau-grade-in-chat.tsx` | C | REWRITTEN | Pau Grade chat panel with deleted improve-walk UI removed. |
| `components/stages/chat/pau-grade-report-card.tsx` | A | PENDING |  |
| `components/stages/chat/voice-call-overlay.tsx` | A | PENDING |  |
| `components/stages/drafting/drafting-stage.tsx` | C | REWRITTEN | Drafting surface keeping flow-checks navigation in /chat, blocking conversational replies from sentence saves, and removing the Continue anyway button. |
| `components/stages/flow-checks/flow-check-flag-panel.tsx` | C | DELETED | Dead legacy Flow Check flag panel deleted; removed from LEGACY_DEBT in legacy-guard.test.ts. |
| `components/stages/flow-checks/flow-checks-stage.tsx` | bridge | KEPT-BRIDGE | Later panel delegating explainFlagLocally and rewrite-ask guards to shared flag-ask-coach, setting --rw-dock-h to 0px while mounted, adding phone bottom clearance, recording guarded Ask timing telemetry and clientTiming relay, scrolling new replies into view, and keeping zero sentence saves from Ask or rewrite asks. |
| `components/stages/loop/coaching-loop.tsx` | C | REWRITTEN | Legacy Stage 2 loop unmounted from live app with "This looks right", SkeletonPauHandoffChat, ProductNotes "Your note:", and dead /intake/brief mount fetch removed (LEGACY_DEBT cleared). |
| `components/stages/loop/live-turns.tsx` | A | PENDING |  |
| `components/stages/loop/outline-chat.tsx` | C | REWRITTEN | Outline chat view opening the reply box empty without prefilling saved notes. |
| `components/stages/loop/realtime-voice.tsx` | A | PENDING |  |
| `components/stages/loop/skeleton-pau-handoff-chat.tsx` | C | DELETED | Unreachable legacy "Not yet" Skeleton handoff chat deleted (LEGACY_DEBT cleared). |
| `components/stages/loop/stance-chat.tsx` | C | REWRITTEN | Coaching turn chat with read-back echo, Paste button, Go back links, Continue anyway button, and logic-opener/pass buttons removed. |
| `components/stages/source-hint.tsx` | C | DELETED | Dead legacy source-hint UI deleted (zero live callers, zero tests). |
| `components/stages/stage1/assignment-intake.tsx` | C | REWRITTEN | Reload-safe intake composer transitioning straight to Pau's first coaching turn with SHORT_GATE_LINE, GATE_SAID_REPLY, dead /intake/answers, /intake/next-question, and /intake/brief fetches, fetch-timeout import, reattachNote, Continue anyway, Begin coaching CTA, confirm card, and followup screen removed. |
| `components/stages/stage1/chat-bubbles.tsx` | A | REWRITTEN | Chat bubble layout collapsing long pasted student assignments with an inline toggle while preserving short turns. |
| `components/stages/stage1/chat-composer.tsx` | A | REWRITTEN | Chat composer emitting onFileReady and onRemoveFile hooks for immediate reload-safe upload persistence. |
| `components/stages/stage1/hesitation.tsx` | A | KEPT | Restored hesitation-spark helper for intake coaching. |
| `components/stages/stage1/upload-panel.tsx` | A | REWRITTEN | Upload file staging types supporting server-hydrated files (file: File \| null, persistedFileId) across reloads. |
| `components/stages/stage1/welcome-back.tsx` | C | REWRITTEN | Welcome-back opener with deleted read-only stage context and "See skeleton" button removed. |
| `lib/ai-checker/claim-redirect.ts` | A | REWRITTEN | AI-checker claim redirect targeting /app/papers/[paperId]/chat. |
| `lib/ai/draftGuard.ts` | C | PENDING |  |
| `lib/ai/guard.ts` | A | PENDING |  |
| `lib/ai/research-cache.ts` | A | PENDING |  |
| `lib/assignment/ai-policy-notice.ts` | C | PENDING |  |
| `lib/assignment/can-start-parse.ts` | C | PENDING |  |
| `lib/assignment/missing-important.ts` | C | PENDING |  |
| `lib/assignment/parse.test.ts` | A test | PENDING |  |
| `lib/assignment/store-originals.ts` | A | REWRITTEN | Single-file and batch private storage upload helper skipping already-persisted files so staged uploads survive reload. |
| `lib/chat/loop-steps.ts` | bridge | KEPT-BRIDGE | Neutral turn-step, transcript, yes-check, and copy helpers with formatMoveForwardAsk and formatNoteReadBack deleted. |
| `lib/chat/past-chat.ts` | bridge | KEPT-BRIDGE | Neutral past-chat line types and merge helpers for history drawer. |
| `lib/chat/turn-recorder.ts` | A | KEPT | Chat turn recorder with updated loop-line type import. |
| `lib/coach/answer.ts` | A | REWRITTEN | Coach answer formatter; the "question is optional" rule is gone, whether she asks is her judgment. #480: `offeredPasteReadyClaim` extends the thesis-for-them check to a quoted on-topic claim the student could paste. |
| `lib/coach/effort.ts` | A | REWRITTEN | Per-turn reasoning effort classifier supporting continuous exploration and drafting turns such as "No idea yet". |
| `lib/coach/pau-prompt.ts` | A | REWRITTEN | Pau core brief: suggests a source on her own when a real gap shows (no "only when asked"), no "question is optional" rule; teach versus ask is her judgment, not "teach, then ask"; her voice comes from `lib/coach/personality.ts`. |
| `lib/coach/welcome-back.ts` | C | REWRITTEN | Welcome-back resolver supporting memory-grounded days-away recaps alongside post-lock step resolution. |
| `lib/coaching/chat-log.ts` | C | KEPT | Past-chat log formatter with updated neutral past-chat imports. |
| `lib/coaching/citation-coaching.ts` | A | REWRITTEN | Citation coaching counters and sentence checks counting distinct in-text citations alongside listed required readings. |
| `lib/coaching/connectors.ts` | C | PENDING |  |
| `lib/coaching/exampleLeads.test.ts` | C test | PENDING |  |
| `lib/coaching/exampleLeads.ts` | C | PENDING |  |
| `lib/coaching/highlightReel.ts` | C | PENDING |  |
| `lib/coaching/introFormats.ts` | C | PENDING |  |
| `lib/coaching/leadBatch.ts` | C | KEPT | Lead batch ranking helper with updated neutral cap constant import. |
| `lib/coaching/leadOffer.ts` | C | PENDING |  |
| `lib/coaching/leadPolicy.ts` | C | PENDING |  |
| `lib/coaching/lesson.ts` | C | PENDING |  |
| `lib/coaching/lessonLoop.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, retired LOGIC_CONTINUE export, and deleted outlineExport.ts. |
| `lib/coaching/locked-notes.ts` | C | PENDING |  |
| `lib/coaching/logicCheck.ts` | C | REWRITTEN | Logic check helper with legacy LOGIC_CONTINUE, LOGIC_YES, LOGIC_TWEAK, and LOGIC_PASS deleted. |
| `lib/coaching/logicRevision.test.ts` | C test | PENDING |  |
| `lib/coaching/logicRevision.ts` | C | PENDING |  |
| `lib/coaching/memoryPath.ts` | C | PENDING |  |
| `lib/coaching/memoryTriggers.test.ts` | C test | PENDING |  |
| `lib/coaching/memoryTriggers.ts` | C | PENDING |  |
| `lib/coaching/named-session.ts` | C | PENDING |  |
| `lib/coaching/namedSections.ts` | C | PENDING |  |
| `lib/coaching/outlineExport.ts` | C | DELETED | Dead zero-live-caller legacy outline export helper deleted. |
| `lib/coaching/paragraphShapes.ts` | C | PENDING |  |
| `lib/coaching/probeLogic.ts` | C | KEPT | Probe submit transition helper with updated neutral step import. |
| `lib/coaching/relevance.ts` | C | PENDING |  |
| `lib/coaching/searchLinks.ts` | C | PENDING |  |
| `lib/coaching/searchTerm.ts` | C | PENDING |  |
| `lib/coaching/section-job-model.ts` | C | PENDING |  |
| `lib/coaching/sectionRecap.ts` | C | PENDING |  |
| `lib/coaching/skeletonRow.ts` | C | KEPT | Skeleton row summary helper with updated neutral copy import. |
| `lib/coaching/source-hints.ts` | C | PENDING |  |
| `lib/coaching/sourceCard.ts` | C | PENDING |  |
| `lib/coaching/sourceSummary.ts` | C | PENDING |  |
| `lib/coaching/summaryAudio.ts` | C | PENDING |  |
| `lib/coaching/teach.ts` | C | PENDING |  |
| `lib/coaching/thin.test.ts` | C test | PENDING |  |
| `lib/coaching/thin.ts` | C | PENDING |  |
| `lib/config.ts` | A | KEPT-BRIDGE | Core app constants plus neutral PAU_DISPLAY_NAME label. |
| `lib/demo/store.ts` | A | KEPT-BRIDGE | Demo paper store plus scoped shared-document write persistence with unused reader removed. |
| `lib/drafting/anchors.test.ts` | C test | PENDING |  |
| `lib/drafting/anchors.ts` | C | PENDING |  |
| `lib/drafting/citation-coach-nudge.ts` | C | PENDING |  |
| `lib/drafting/coaching-sentence-meta.ts` | A | KEPT | Drafting sentence meta helper with updated neutral section-row import. |
| `lib/drafting/coaching.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `lib/drafting/draft-citation-coach-fetch.ts` | A | PENDING |  |
| `lib/drafting/example-language.ts` | C | PENDING |  |
| `lib/drafting/flags.test.ts` | C test | PENDING |  |
| `lib/drafting/flow-recheck.ts` | C | KEPT | Flow recheck eligibility helper with updated neutral draft imports. |
| `lib/drafting/framework.ts` | C | PENDING |  |
| `lib/drafting/ghost-structure.ts` | A | KEPT | Ghost structure builder with updated neutral section-row import. |
| `lib/drafting/hiddenPlan.test.ts` | C test | PENDING |  |
| `lib/drafting/hiddenPlan.ts` | C | PENDING |  |
| `lib/drafting/hiddenSignals.ts` | C | PENDING |  |
| `lib/drafting/leak.ts` | C | PENDING |  |
| `lib/drafting/ledger.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `lib/drafting/ledger.ts` | C | PENDING |  |
| `lib/drafting/locked-notes-preserve.ts` | C | KEPT | Note preservation helper with updated neutral section-row import. |
| `lib/drafting/locked-plan.ts` | C | PENDING |  |
| `lib/drafting/readback.ts` | C | PENDING |  |
| `lib/drafting/resume-beat.ts` | bridge | KEPT-BRIDGE | Neutral drafting helpers exporting single Option A `resolveDraftFocusSection` shared by My Papers, Paper Home, bridge, and chat. |
| `lib/drafting/section-flow-check.ts` | C | PENDING |  |
| `lib/drafting/section-intents.ts` | C | KEPT | Section drafting intent helper with updated neutral section-row import. |
| `lib/drafting/section-kind.ts` | C | PENDING |  |
| `lib/drafting/section-label.ts` | C | PENDING |  |
| `lib/drafting/sentences.ts` | C | PENDING |  |
| `lib/drafting/serial-section-sentence-save.ts` | A | PENDING |  |
| `lib/drafting/variants.ts` | C | PENDING |  |
| `lib/flow-checks/analyze-heuristic.ts` | A | PENDING |  |
| `lib/flow-checks/assignment-bibliography.ts` | A | PENDING |  |
| `lib/flow-checks/citation-article-rate-limit.ts` | A | PENDING |  |
| `lib/flow-checks/citation-article-search.ts` | A | PENDING |  |
| `lib/flow-checks/citation-claims.ts` | A | PENDING |  |
| `lib/flow-checks/citation-coaching-flags.ts` | A | PENDING |  |
| `lib/flow-checks/citation-crossref.ts` | A | PENDING |  |
| `lib/flow-checks/citation-page-meta.ts` | A | PENDING |  |
| `lib/flow-checks/client-payload.ts` | C | PENDING |  |
| `lib/flow-checks/coaching-pattern.ts` | C | PENDING |  |
| `lib/flow-checks/context.ts` | A | PENDING |  |
| `lib/flow-checks/example-paste-guard.ts` | C | PENDING |  |
| `lib/flow-checks/fix.ts` | A | REWRITTEN | Sentence replacement helper honouring authoritative stored sentence boundaries without moving student punctuation. |
| `lib/flow-checks/flag-sanitize.ts` | A | PENDING |  |
| `lib/flow-checks/flow-formatting-context.ts` | A | KEPT-BRIDGE | Formatting context plus neutral export-option view helpers. |
| `lib/flow-checks/formatting-stage.ts` | A | PENDING |  |
| `lib/flow-checks/formatting.ts` | A | PENDING |  |
| `lib/flow-checks/incremental-analysis.ts` | A | REWRITTEN | Incremental Flow Checks merge/reconcile preserving flags and resolutions on untouched sentence slots inside changed sections. |
| `lib/flow-checks/open-plan.ts` | C | PENDING |  |
| `lib/flow-checks/paper-sentences.ts` | A | KEPT | Paper sentence flattener with updated neutral draft imports. |
| `lib/flow-checks/paraphrase-overlap.ts` | C | PENDING |  |
| `lib/flow-checks/progress.ts` | C | PENDING |  |
| `lib/flow-checks/reading-backfill.ts` | A | KEPT | Reading backfill helper with updated neutral turn-type import. |
| `lib/flow-checks/reading-details.ts` | C | PENDING |  |
| `lib/flow-checks/reasons.ts` | A | REWRITTEN | Flow Check flag reason, coaching view, and human-readable flag label helpers normalizing space, hyphen, and underscore raw flag types. |
| `lib/flow-checks/session-view.ts` | C | KEPT | Formatting session view helper with updated neutral export imports. |
| `lib/flow-checks/source-text.ts` | A | PENDING |  |
| `lib/flow-checks/types.ts` | A | REWRITTEN | Flow Check analysis types recording optional sentenceHashes, flowSentenceSlotKey, and citationCoachingAttached for stable incremental rechecks and cache reuse. |
| `lib/intake/reading-source-check-sync.ts` | A | PENDING |  |
| `lib/intake/source-text-storage.ts` | A | PENDING |  |
| `lib/papers/account.ts` | A | PENDING |  |
| `lib/papers/beta-bypass.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `lib/papers/draft-resume.test.ts` | C test | PENDING |  |
| `lib/papers/draft-resume.ts` | C | PENDING |  |
| `lib/papers/draft-sections.ts` | A | KEPT | Draft section parser with updated neutral section-row import. |
| `lib/papers/load.ts` | A | REWRITTEN | Parallelized paper and portal loader deriving initialConversationTurns, memoryRecap, flagAskTurns, and hasStoredFlowAnalysis from one autosave fetch. |
| `lib/papers/local-draft.ts` | A | PENDING |  |
| `lib/papers/outline.test.ts` | C test | PENDING |  |
| `lib/papers/outline.ts` | C | PENDING |  |
| `lib/papers/persist.ts` | A | REWRITTEN | Client field persistence helper with deleted paste-block gate removed. |
| `lib/papers/resume.ts` | C | REWRITTEN | Paper resume helpers forwarding allSectionsDone from laterStepFor into resolvePaperWelcomeStage. |
| `lib/papers/section-sentence-save.ts` | A | REWRITTEN | Sentence store reconciliation preserving authoritative stored boundaries when prose matches and offering slot replacement. |
| `lib/papers/section-text-hash.ts` | A | KEPT | Section text hash helper with updated neutral draft import. |
| `lib/papers/sentence-records.ts` | A | PENDING |  |
| `lib/papers/shared-document.ts` | A | REWRITTEN | Canonical shared paper document model with per-op opIds deduplication across revisions and duplicate:true no-op results. |
| `lib/papers/status.ts` | C | KEPT | Unified later-step and status label resolver (paperLaterStep, paperListLaterStatus, paperListStatus) for My Papers and PaperHome. |
| `lib/papers/student-paper.ts` | A | KEPT-BRIDGE | Student paper export builders plus neutral draft-section helpers. |
| `lib/papers/use-draft-save.ts` | A | PENDING |  |
| `lib/papers/use-shared-document.ts` | A | REWRITTEN | Client shared-document store exporting refreshSharedDocument and actor-aware seedSharedDocument for Pau-authored outlines alongside idempotent op-batched auto-save. |
| `lib/pau-grade/api-response.ts` | A | PENDING |  |
| `lib/pau-grade/citation-audit.ts` | A | PENDING |  |
| `lib/pau-grade/client-view.ts` | C | PENDING |  |
| `lib/pau-grade/criterion-assessment.ts` | A | PENDING |  |
| `lib/pau-grade/deliverable-client.ts` | A | PENDING |  |
| `lib/pau-grade/deliverable-filename.ts` | A | PENDING |  |
| `lib/pau-grade/deliverable-types.ts` | A | PENDING |  |
| `lib/pau-grade/enrich-snapshot.ts` | A | PENDING |  |
| `lib/pau-grade/example-rotation.ts` | A | PENDING |  |
| `lib/pau-grade/finalize-snapshot.ts` | A | PENDING |  |
| `lib/pau-grade/grade-export.ts` | A | PENDING |  |
| `lib/pau-grade/grade-heuristic.ts` | A | KEPT | Pau Grade heuristic scorer with updated neutral draft import. |
| `lib/pau-grade/grade-paper-context.ts` | A | PENDING |  |
| `lib/pau-grade/history.ts` | A | PENDING |  |
| `lib/pau-grade/improvement-hint.ts` | A | PENDING |  |
| `lib/pau-grade/model-grade-prompt.ts` | A | KEPT | Pau Grade model prompt builder with updated neutral draft import. |
| `lib/pau-grade/open-sections.ts` | C | KEPT | Open sections helper with updated neutral draft import. |
| `lib/pau-grade/overall-reasoning.ts` | A | KEPT | Overall grade reasoning builder with updated neutral draft import. |
| `lib/pau-grade/section-texts.ts` | A | KEPT | Grade section text extractor with updated neutral draft import. |
| `lib/pau-grade/seed-from-autosaves.ts` | A | PENDING |  |
| `lib/pau-grade/stale-grade.ts` | A | PENDING |  |
| `lib/server/ai-checker/bootstrap-claim.ts` | A | KEPT | AI-checker claim bootstrap with updated neutral stage-row import. |
| `lib/server/flow-checks/attach-citation-coaching.ts` | A | PENDING |  |
| `lib/server/flow-checks/build-session-view.ts` | C | PENDING |  |
| `lib/server/flow-checks/paper-context.ts` | A | REWRITTEN | Flow Check paper context loader reading shared_document prose with fresher legacy draft overlay. |
| `lib/server/flow-checks/persist-source-text-cache.ts` | A | PENDING |  |
| `lib/server/flow-checks/resolve-source-texts.ts` | A | PENDING |  |
| `lib/server/flow-checks/run-analysis.ts` | A | PENDING |  |
| `lib/server/flow-checks/run-formatting.ts` | A | KEPT | Server formatting runner with updated import and const lint fix. |
| `lib/server/flow-checks/store.ts` | A | PENDING |  |
| `lib/server/ghost/store.ts` | A | PENDING |  |
| `lib/server/hiddenDraft/generate.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/guard.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/purge.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/store.ts` | C | PENDING |  |
| `lib/server/paper-context/store.ts` | A | REWRITTEN | Paper context store delegating loadPauContextBlock to unified memory retrieval and forwarding preloaded paperRow, conversationRow, sharedDoc, and assignmentRow. |
| `lib/server/papers/draft-sentences-store.ts` | A | PENDING |  |
| `lib/server/papers/shared-document-store.ts` | A | REWRITTEN | Server shared-document CAS store mirroring deleted sections, zero-section loop_session updates, and cleared notes cleanly into legacy autosave rows alongside idempotent opIds. |
| `lib/server/pau-grade/citation-audit-source.ts` | A | PENDING |  |
| `lib/server/pau-grade/deliverable-store.ts` | A | PENDING |  |
| `lib/server/pau-grade/generate-deliverable.ts` | A | PENDING |  |
| `lib/server/pau-grade/run-grade.ts` | A | KEPT | Server Pau Grade runner with updated import and const lint fix. |
| `lib/server/pau-grade/store.ts` | A | PENDING |  |
| `lib/server/readback/build.ts` | C | PENDING |  |
| `lib/server/readback/index.ts` | C | PENDING |  |
| `lib/server/skeleton/ghost.ts` | A | PENDING |  |
| `lib/session-events.ts` | A | PENDING |  |
| `lib/skeleton/build.ts` | A | PENDING |  |
| `lib/skeleton/live.ts` | A | REWRITTEN | Skeleton live-event store bridged to the shared paper document store. |
| `lib/skeleton/living-model.ts` | A | DELETED | Legacy Living Skeleton model deleted; live autosave and post-drafting helpers relocated to lib/skeleton/sections.ts. |
| `lib/skeleton/living-nav.ts` | A | DELETED | Legacy 4-screen Skeleton modal nav stack deleted with SkeletonOverlay. |
| `lib/skeleton/pau-handoff-coach.ts` | C | REWRITTEN | Skeleton handoff brief: the "question is optional" rule is gone; never rewriting their sentence stays. |
| `lib/skeleton/pau-handoff.ts` | C | KEPT | Skeleton handoff type and chat-route href helper with dead event/hook exports removed. |
| `lib/skeleton/replacement-sentence.ts` | C | DELETED | Dead handoff replacement-sentence helper deleted together with skeleton-pau-handoff-chat.tsx. |
| `lib/skeleton/sections.ts` | A | KEPT | Skeleton section builder plus relocated isPaperPastDrafting, flowProgressRawFromAutosavePayload, and sentenceRecordsFromAutosavePayload helpers. |
| `lib/skeleton/shape.ts` | A | PENDING |  |
| `lib/skeleton/tidy.ts` | C | PENDING |  |
| `lib/skeleton/use-skeleton.ts` | A | PENDING |  |
| `lib/stage1/assignment-draft.ts` | C | REWRITTEN | Reload-safe assignment text and staged-file draft serialization with legacy reattachNote deleted. |
| `lib/stage1/chat-copy.ts` | C | REWRITTEN | Intake prompt and nudge copy with BEGIN_COACHING deleted and removed from LEGACY_DEBT. |
| `lib/stage1/coaching-plan.ts` | C | PENDING |  |
| `lib/stage1/early-stance.ts` | C | PENDING |  |
| `lib/stage1/intake-resume.test.ts` | C test | PENDING |  |
| `lib/stage1/intake-resume.ts` | C | PENDING |  |
| `lib/stage1/interest-tags.test.ts` | C test | PENDING |  |
| `lib/stage1/interest-tags.ts` | C | PENDING |  |
| `lib/stage1/leads.test.ts` | C test | PENDING |  |
| `lib/stage1/leads.ts` | C | PENDING |  |
| `lib/stage1/local-position.ts` | C | PENDING |  |
| `lib/stage1/north-turns.ts` | C | KEPT-BRIDGE | Intake turn helpers plus neutral affirmation, leader, and word-count helpers. |
| `lib/stage1/paper-context.ts` | A | REWRITTEN | Paper context types and helpers carrying optional openingCoachingTurn, stage-free continuous coaching purpose copy, and un-exported brief-route-only helpers. |
| `lib/stage1/readback-reading-label.ts` | C | KEPT | APA reference label parser with const lint fix. |
| `lib/stage1/reading-label.ts` | C | PENDING |  |
| `lib/stage1/reading-merge.ts` | A | PENDING |  |
| `lib/stage1/reading-status.ts` | C | KEPT | Reading status label helper with updated PAU_DISPLAY_NAME import. |
| `lib/stage1/readings.ts` | A | PENDING |  |
| `lib/stage1/sheet-facts.ts` | C | PENDING |  |
| `lib/stage1/single-name.ts` | C | PENDING |  |
| `lib/stage1/source-capture.ts` | A | KEPT-BRIDGE | Source capture plus neutral turn-list and field-confirm helpers. |
| `lib/stage1/spark.ts` | C | PENDING |  |
| `lib/stage1/starting-point.ts` | C | KEPT | Starting-point helper with updated neutral leader-name import. |
| `lib/stage1/story-angles.ts` | C | PENDING |  |
| `lib/stage1/story-reflect.ts` | C | KEPT | Story reflection helper with updated neutral text-helper import. |
| `lib/stage1/voice-count.test.ts` | C test | PENDING |  |
| `lib/stage1/voice-turn.ts` | A | REWRITTEN | Stage 1 voice helpers with Begin coaching gate choice removed and dropped from LEGACY_DEBT. |
| `lib/stage1/voice.test.ts` | A test | PENDING |  |
| `lib/stage1/voice.ts` | A | PENDING |  |
| `lib/stage2/fit-check.ts` | C | KEPT | Topic fit-check helper with updated neutral word-count import. |
| `lib/stages/open-papers.ts` | C | PENDING |  |
| `lib/stages/outline-map.ts` | C | PENDING |  |
| `lib/stages/outline-voice.ts` | C | PENDING |  |
| `lib/stages/resume-section.ts` | C | PENDING |  |
| `lib/stages/section-lookahead.ts` | C | DELETED | Dead Stage 2 lookahead helper deleted (zero live callers). |
| `lib/stages/stance-intent.ts` | C | PENDING |  |
| `lib/voice/drafting-voice-transcript.ts` | A | PENDING |  |
| `lib/voice/flow-check-voice.ts` | C | PENDING |  |
| `lib/voice/realtime/client.ts` | A | PENDING |  |
| `lib/voice/realtime/flow-state.ts` | C | PENDING |  |
| `lib/voice/realtime/persona.ts` | A | REWRITTEN | One voice brief for every call, built from the goal, Pau's North Star voice and the plain state block; the stage briefs ("Begin coaching", roadmap, lock) and the quip line are gone. |
| `lib/voice/realtime/relay.ts` | A | REWRITTEN | Realtime voice relay with deleted gate event removed. |
| `lib/voice/realtime/turns.ts` | C | PENDING |  |
| `lib/voice/speech.ts` | A | PENDING |  |
| `tests/unit/ai-checker-pr3.test.ts` | C test | PENDING |  |
| `tests/unit/ai-checker-pr361-fixes.test.ts` | C test | PENDING |  |
| `tests/unit/ai-checker-qa-378.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/ai-policy-notice.test.ts` | C test | PENDING |  |
| `tests/unit/answers-latest.test.ts` | C test | DELETED | Legacy test whose sole subject was deleted intake/answers/route.ts. |
| `tests/unit/assignment-card-facts.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/body-map.test.ts` | A test | PENDING |  |
| `tests/unit/can-start-parse.test.ts` | C test | PENDING |  |
| `tests/unit/chat-intake.test.ts` | C test | KEPT | Intake composer tests trimmed of retired BEGIN_COACHING grep. |
| `tests/unit/chat-log.test.ts` | C test | KEPT | Unit test updated for deleted formatNoteReadBack, retired Paste button, and deleted ChatLog UI while keeping chat-log helpers covered. |
| `tests/unit/chat-thread.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired BEGIN_COACHING grep. |
| `tests/unit/citation-article-search-ui.test.ts` | A test | PENDING |  |
| `tests/unit/citation-article-search.test.ts` | A test | PENDING |  |
| `tests/unit/citation-coach-nudge.test.ts` | C test | PENDING |  |
| `tests/unit/citation-coaching.test.ts` | A test | PENDING |  |
| `tests/unit/citation-interstitial-title.test.ts` | A test | PENDING |  |
| `tests/unit/citation-page-meta.test.ts` | A test | PENDING |  |
| `tests/unit/citation-pubmed-meta.test.ts` | A test | PENDING |  |
| `tests/unit/coaching-example-copy-guard.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/coaching-loop-hooks.test.ts` | C test | KEPT | Hooks-order regression test with deleted SkeletonPauHandoffChat case removed. |
| `tests/unit/coaching-question.test.ts` | C test | PENDING |  |
| `tests/unit/confirm-paste.test.ts` | C test | KEPT | Unit test updated for retired Paste button and deleted formatNoteReadBack while keeping applyPaste and replyBoxAfterPaste covered. |
| `tests/unit/draft-box-reload.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/draft-citation-coach-fetch.test.ts` | A test | PENDING |  |
| `tests/unit/draft-visit-status.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/drafting-from-locked.test.ts` | A test | KEPT | Unit test updated for Option A unified section resolver (`resume.sectionKey` honoured before first draft). |
| `tests/unit/drafting-polish-257.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/drafting-qa-p2-p3.test.ts` | A test | KEPT | Unit test updated for Option A unified section resolver (`resume.sectionKey` honoured before first draft). |
| `tests/unit/drafting-qa-walk.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/drafting-stage-hooks.test.ts` | C test | PENDING |  |
| `tests/unit/drafting-voice-transcript.test.ts` | A test | PENDING |  |
| `tests/unit/early-stance.test.ts` | C test | PENDING |  |
| `tests/unit/edit-page-label.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/ethos-narrow.test.ts` | C test | PENDING |  |
| `tests/unit/example-paste-guard.test.ts` | C test | PENDING |  |
| `tests/unit/export-flow-offer-ui.test.ts` | A test | DELETED | Deleted B test for removed export flow-offer UI. |
| `tests/unit/export-flow-offer.test.ts` | A test | DELETED | Deleted B test for removed export flow-offer gate. |
| `tests/unit/export-stage-colton.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/flow-check-voice.test.ts` | C test | KEPT | Flow Check voice payload/dedupe tests with deleted flow-check-flag-panel.tsx grep removed. |
| `tests/unit/flow-checks-full-build.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/flow-checks-stage.test.ts` | A test | KEPT | Flow Checks unit tests with UI check retargeted from deleted flow-check-flag-panel.tsx to flow-checks-stage.tsx. |
| `tests/unit/flow-coaching-hints.test.ts` | A test | KEPT | Flow coaching hints unit tests with UI checks retargeted from deleted flow-check-flag-panel.tsx to flow-checks-stage.tsx. |
| `tests/unit/flow-format-pr291-review.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round4.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round5.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round6.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round7.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr292-exact-qa.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/flow-format-pr292-round5.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/flow-format-pr292-round6.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/flow-format-qa-cit129.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-qa-fixtures.test.ts` | A test | PENDING |  |
| `tests/unit/flow-open-no-citation-search.test.ts` | C test | PENDING |  |
| `tests/unit/formatting-pr383-fixes.test.ts` | A test | PENDING |  |
| `tests/unit/formatting-stage-colton.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/incremental-recheck-regrade.test.ts` | A test | PENDING |  |
| `tests/unit/inline-edit-and-voice-warn.test.ts` | C test | KEPT | Inline-edit and background-voice tests trimmed of retired BEGIN_COACHING grep. |
| `tests/unit/intake-resume-complete.test.ts` | C test | PENDING |  |
| `tests/unit/intake-source-pdf-uploads.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake-source-pdf-uploads UI grep. |
| `tests/unit/interest-tags.test.ts` | C test | PENDING |  |
| `tests/unit/label-pin.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/label-qa84.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/label-stable.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/later-stage-exit.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/lead-offer-recap.test.ts` | C test | KEPT | Unit test updated for deleted formatNoteReadBack and end-of-loop chat continuation without /app push. |
| `tests/unit/leads-voice.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired BEGIN_COACHING grep. |
| `tests/unit/length-not-sections.test.ts` | C test | PENDING |  |
| `tests/unit/lesson-header.test.ts` | C test | PENDING |  |
| `tests/unit/living-skeleton-sibling-trust.test.ts` | A test | DELETED | Superseded living-model sibling-trust test deleted with living-model.ts; draft-sentences-store coverage moved to v3-p4c-hand-edit-removed.test.ts. |
| `tests/unit/living-skeleton-storage.test.ts` | A test | DELETED | Superseded living-model storage test deleted with living-model.ts; helper and draft-sentences-store coverage moved to v3-p4c-hand-edit-removed.test.ts. |
| `tests/unit/living-skeleton-ui.test.ts` | A test | DELETED | Superseded dark-overlay Skeleton UI test suite deleted (covered by v3-p3a and v3-p3b suites). |
| `tests/unit/loading-feedback.test.ts` | C test | PENDING |  |
| `tests/unit/local-draft.test.ts` | A test | PENDING |  |
| `tests/unit/lock-in-8979.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/lockin-discussion.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/main-chat-v3.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/main-chat-voice.test.ts` | C test | KEPT | Main-chat voice tests with deleted skeleton-hand-edit.tsx grep removed. |
| `tests/unit/missing-important.test.ts` | C test | PENDING |  |
| `tests/unit/narrow-reason.test.ts` | C test | PENDING |  |
| `tests/unit/northstar-stage1.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/notsure-neutral.test.ts` | C test | PENDING |  |
| `tests/unit/open-papers.test.ts` | C test | PENDING | Updated assertion for end-of-loop chat continuation without /app push. |
| `tests/unit/outline-voice.test.ts` | A test | PENDING |  |
| `tests/unit/owner-dashboard.test.ts` | C test | PENDING |  |
| `tests/unit/paper-a-readback-n132.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/paper-a-readback-n133.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/paper-a-readback-n134.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-chat-hand-export.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-chat-scroll.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-chunk1.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-deliverable-export.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-gating-citation.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-get-stale.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-hand-graded.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-incremental-fresh-notes.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-incremental-model.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-polish-265-267.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-pool-only.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-render-version.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-section-texts.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-stage.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pau-grade-story-angle.test.ts` | A test | PENDING |  |
| `tests/unit/pau-handoff-answer-route.test.ts` | A test | PENDING |  |
| `tests/unit/pau-handoff-coach.test.ts` | C test | PENDING |  |
| `tests/unit/pc28.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc29-voice-client.test.ts` | A test | PENDING |  |
| `tests/unit/pc29-voice-onscreen.test.ts` | A test | PENDING |  |
| `tests/unit/pc29-voice-turns.test.ts` | A test | PENDING |  |
| `tests/unit/pc29b-followups.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc29c-cutoffs.test.ts` | A test | PENDING |  |
| `tests/unit/pc29d-side-answers.test.ts` | A test | PENDING |  |
| `tests/unit/pc30-followups.test.ts` | A test | PENDING |  |
| `tests/unit/pc30-qa.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, deleted SkeletonOverlay blocks, and removed See skeleton assertion. |
| `tests/unit/pc30-skeleton.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc31-pau-upgrade.test.ts` | A test | PENDING |  |
| `tests/unit/pc31-qa-retest.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc31-source-quality.test.ts` | C test | PENDING |  |
| `tests/unit/pc31-t213u.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-fit-check.test.ts` | C test | PENDING |  |
| `tests/unit/pc32-ghost-exposure.test.ts` | C test | PENDING |  |
| `tests/unit/pc32-polish-stage1.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake next-question/answers routes. |
| `tests/unit/pc32-polish.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and removed ChatLog slice. |
| `tests/unit/pc32-qa551.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc32-qa615.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-stage1-short.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, retired BEGIN_COACHING grep, deleted SHORT_GATE_LINE, and deleted intake/brief route. |
| `tests/unit/pc32-voice-background.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake/next-question/route.ts. |
| `tests/unit/pc38-qa94-95.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted BEGIN_COACHING export. |
| `tests/unit/pc38-stage1-intake.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, deleted reattachNote helper, retired Begin coaching CTA test, and deleted intake/brief route. |
| `tests/unit/pc39-chunk3.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted SkeletonOverlay test. |
| `tests/unit/pc39-qa-followup.test.ts` | A test | KEPT | Unit test updated to assert end-of-loop chat continues without /app push. |
| `tests/unit/pc39-qa110.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc39-qa112.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/pc39-qa114.test.ts` | C test | KEPT | Unit test updated to assert end-of-loop chat continues without /app push. |
| `tests/unit/pc39-research-loop.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and removed dark-overlay dock greps. |
| `tests/unit/pc39-stage1-voice.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired beginCoachingCta grep. |
| `tests/unit/pc39-t294.test.ts` | A test | KEPT | Unit tests with deleted section-lookahead.ts, story-pick/route.ts, and retired data-go-back checks removed. |
| `tests/unit/pc39-t299.test.ts` | A test | KEPT | Unit tests with deleted story-pick/route.ts and retired data-go-back checks removed while keeping assignment-intake guard. |
| `tests/unit/pc39-t302.test.ts` | C test | PENDING |  |
| `tests/unit/prc-slot-save-order.test.ts` | A test | KEPT | Unit tests verifying single-flight serialization, per-op opIds idempotency across retries and reload, route pass-through, and SkeletonWorkspacePanel sync status honesty. |
| `tests/unit/qa-0116.test.ts` | A test | KEPT | Rapid-send and intake tests trimmed of retired BEGIN_COACHING grep. |
| `tests/unit/qa-0306.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired Begin coaching greps. |
| `tests/unit/qa-0603.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, retired BEGIN_COACHING grep, and deleted intake/brief route. |
| `tests/unit/qa-0702.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake/brief route. |
| `tests/unit/qa-0831.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake/brief route. |
| `tests/unit/qa-0937.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired intake/brief timeout grep. |
| `tests/unit/qa-1021.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-103-probe-ui.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1038.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and retired LOGIC_CONTINUE button. |
| `tests/unit/qa-111-stage1-crash.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1140-logic.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1140.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1148.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and removed ChatLog slice. |
| `tests/unit/qa-1208.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1225.test.ts` | C test | KEPT | Unit tests with deleted story-options/route.ts check removed while keeping assignment-intake guard. |
| `tests/unit/qa-1408.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1431.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1443.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1535.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1546.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1600-tone.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1642.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1703.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-172-174.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-1744.test.ts` | A test | KEPT | Unit test updated for empty-on-open outline reply box and removed useSkeletonPauHandoff hook. |
| `tests/unit/qa-179-180.test.ts` | C test | KEPT | Logic-check unit test trimmed of retired LOGIC_CONTINUE button greps. |
| `tests/unit/qa-1853.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1921.test.ts` | A test | PENDING |  |
| `tests/unit/qa-2008.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-2045.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-92a-minor.test.ts` | C test | PENDING | Updated assertion for end-of-loop chat continuation without /app push. |
| `tests/unit/qa-api-contracts.test.ts` | C test | PENDING |  |
| `tests/unit/qa-followups-0901.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n130-fixes.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n136-citation-coaching.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n137-draft-save.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n137-source-text.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n138-rapid-sentence-save.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n139-cadesky-source-route.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n148-intake-upload-attribution.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n149-intake-persist-attribution.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports, removed stage gates, and deleted intake-source-pdf-uploads UI grep. |
| `tests/unit/qa-n150-p3-polish.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n151-flow-flags-dedupe.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n152-intake-polish.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n152-url-keys-sequence.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n153-intake-real-path.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-n154-p3-polish.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n155-export-cites.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n188-pau-grade.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-paste-grader-flow.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-paste-section-193.test.ts` | C test | KEPT | Unit test updated with inline read-back fixture after formatNoteReadBack deletion. |
| `tests/unit/qa-pau-flow-export.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/qa-prod-60d.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/reading-backfill-flow.test.ts` | A test | PENDING |  |
| `tests/unit/reading-source-check-sync.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/ready-for-stance-copy.test.ts` | C test | PENDING |  |
| `tests/unit/realtime-client-reconnect.test.ts` | C test | PENDING |  |
| `tests/unit/realtime-relay.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/realtime-stage1.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/realtime-voice.test.ts` | A test | PENDING |  |
| `tests/unit/rename-job-keep.test.ts` | C test | PENDING |  |
| `tests/unit/roadmap-job-lines.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/round4.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/round5.test.ts` | A test | PENDING |  |
| `tests/unit/round5b.test.ts` | A test | PENDING |  |
| `tests/unit/round6.test.ts` | C test | PENDING |  |
| `tests/unit/round6b.test.ts` | C test | PENDING |  |
| `tests/unit/rules-0154.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/screen-lines.test.ts` | A test | PENDING |  |
| `tests/unit/search-query.test.ts` | C test | PENDING |  |
| `tests/unit/section-and-title.test.ts` | C test | PENDING |  |
| `tests/unit/section-job-line.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/section-paper-text.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/sentence-storage-pc46.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/sentences-reload-dedupe.test.ts` | C test | PENDING |  |
| `tests/unit/sentences-search.test.ts` | C test | PENDING |  |
| `tests/unit/sheet-facts.test.ts` | C test | PENDING |  |
| `tests/unit/signup-existing-account.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/single-reply.test.ts` | A test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/skeleton-fix.test.ts` | A test | KEPT | Shape, title, and direction unit tests with obsolete SkeletonOverlay dock grep removed. |
| `tests/unit/skeleton-hand-edit.test.ts` | A test | DELETED | Superseded SkeletonHandEditPane test deleted (covered by v3-p3a and v3-p3b suites). |
| `tests/unit/skeleton-pau-handoff.test.ts` | A test | DELETED | Deleted together with sole subjects skeleton-pau-handoff-chat.tsx and replacement-sentence.ts. |
| `tests/unit/source-hints.test.ts` | A test | PENDING |  |
| `tests/unit/source-tiers.test.ts` | C test | PENDING |  |
| `tests/unit/stage-progress-race.test.ts` | C test | DELETED | Deleted B test for removed stage-progress route race. |
| `tests/unit/stage23-gate-parity.test.ts` | C test | KEPT | Unit test updated for neutral bridge imports and removed stage gates. |
| `tests/unit/story-angles.test.ts` | C test | PENDING |  |
| `tests/unit/style-negation.test.ts` | A test | PENDING |  |
| `tests/unit/t204u-exact.test.ts` | C test | KEPT | Intake turn-structure tests trimmed of retired BEGIN_COACHING grep. |
| `tests/unit/t204u-story.test.ts` | A test | KEPT | Intake flow tests trimmed of retired BEGIN_COACHING grep. |
| `tests/unit/teach-opening.test.ts` | C test | PENDING |  |
| `tests/unit/topic-phrase.test.ts` | C test | PENDING |  |
| `tests/unit/transcript.test.ts` | C test | PENDING |  |
| `tests/unit/unlimited-access.test.ts` | C test | PENDING |  |
| `tests/unit/unsure-teach-ask.test.ts` | A test | KEPT | Unit test updated after formatNoteReadBack deletion while keeping unsure teach-then-ask assertions intact. |
| `tests/unit/voice-spark.test.ts` | A test | PENDING |  |
| `tests/unit/welcome-back-stage.test.ts` | C test | PENDING |  |

## Scripted-reply removals (North Star strip run, audit items A1, A3, A5, A6, A14)

One row per removal. Each has a test in `tests/unit/strip-scripts.test.ts` (source scan plus behavior).

| Removed | Where | Status | Replaced by |
| --- | --- | --- | --- |
| Reply templates ("Good, the X is set", "Got it." plus a stock question, "Every part of your paper has your writing in it now", moving a section announcement in order) | `lib/coach/continuous-progress.ts` | DELETED | `progressForPau` context (sections and their state, what the student said is done, next in outline order, last question Pau asked); Pau decides what to say |
| Repeat guard and move-on lines ("I've said enough about that part", "That note is already on the table", "I won't keep repeating that point") and the stock closing questions | `lib/coach/continuous-progress.ts` | DELETED | Pau sees the transcript and her last question; nothing rewrites her reply |
| Scripted fallback turn and fallback questions ("That gives us a solid thread to build from", "starting from scratch is completely normal"), `guardRepeatQuestion` | `lib/coach/continuous-turn.ts` | DELETED | One retry, then a short honest error (`CONTINUOUS_REPLY_FAILURE`); every failure is logged as `fallback: true` |
| 14-rule list and 10-field reply form | `lib/coach/continuous-turn.ts` | DELETED | Pau's reply is plain text with no schema (`grokChatText`, paragraphs split on blank lines); the Skeleton bookkeeping is a separate call (`CONTINUOUS_CAPTURE_SCHEMA`, `buildContinuousCaptureSystem`) |
| "Section finished" and "earlier line" template overrides (`dropUntrueFinished`, `missingEarlierLine` as a reply) | `lib/coach/continuous-progress.ts`, route | REWRITTEN | `skeletonConflictNote` and `pageCheckFor`: a contradiction makes Pau answer again with the reason, or tells her up front; only the false sentence is ever trimmed |
| "Offer sources only when they ask" and "Only after they asked for sources" | `lib/coach/pau-prompt.ts` | REWRITTEN | She may suggest a source when a real gap shows |
| "A question is optional" and "exactly one question" | `lib/coach/pau-prompt.ts`, `lib/coach/answer.ts`, `lib/skeleton/pau-handoff-coach.ts`, route | DELETED | Pau decides whether to ask |
