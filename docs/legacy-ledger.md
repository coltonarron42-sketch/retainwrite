# Legacy ledger

Every file the Dec 12, 2026 keep list (`strip-keep-list-2026-12-12.md`) marked A (restore), C (unsure), or an A/C test, that still exists after the narrow strip (PR for `strip/legacy-gates-narrow`). B files were deleted by that strip and are not listed.

Class `bridge` = kept by the narrow strip only so a signed-in student can still start and continue a paper (the B route /stage/[n] and stage-shell were the only chat mount; the B routes assignment/confirm and intake/complete held the only server save for intake). They are restored with their gate logic removed and must be REWRITTEN or DELETED as the continuous-chat replacement lands.

Rules:
- Status starts as PENDING. Every phase PR that touches a file in this table updates its row to DELETED, REWRITTEN or KEPT, with a one-line purpose in the continuous-chat + living-Skeleton model.
- A PR that touches a ledger file without updating its row does not merge.
- `tests/unit/legacy-guard.test.ts` reads this table: a path on its legacy-copy debt list must stay PENDING here until the old copy is gone, and only KEPT rows (with a reason) may be allowlisted.
- The build is done only when this table has zero PENDING rows and the morning stage-model audit prompt, rerun verbatim, shows zero conflicts.

| Path | Class | Status | Purpose |
| --- | --- | --- | --- |
| `app/api/ai-checker/claim/route.ts` | A | PENDING |  |
| `app/api/cron/hidden-draft-purge/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/assignment/confirm/route.ts` | bridge | PENDING |  |
| `app/api/papers/[paperId]/assignment/followup/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/assignment/parse/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/assignment/reply/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/autosave/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/coach/answer/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/coach/fit/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/coaching-examples/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/draft/citation-coach/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/draft/readback/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/export/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/advance/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/citation-articles/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/formatting/route.ts` | A | PENDING |  |
| `app/api/papers/[paperId]/flow-checks/open/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/hidden-draft/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/answers/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/brief/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/complete/route.ts` | bridge | PENDING |  |
| `app/api/papers/[paperId]/intake/next-question/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/spark/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/story-options/route.ts` | C | PENDING |  |
| `app/api/papers/[paperId]/intake/story-pick/route.ts` | C | PENDING |  |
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
| `app/app/papers/[paperId]/chat/page.tsx` | bridge | PENDING |  |
| `app/app/papers/[paperId]/page.tsx` | A | PENDING |  |
| `components/ai-checker/ai-checker-grade-result.tsx` | A | PENDING |  |
| `components/app/dashboard.tsx` | A | PENDING |  |
| `components/app/new-paper-flow.tsx` | A | PENDING |  |
| `components/billing/checkout-options.tsx` | A | PENDING |  |
| `components/checker/checker-tool.tsx` | C | PENDING |  |
| `components/coaching/lead-batch.tsx` | C | PENDING |  |
| `components/coaching/memory-triggers.tsx` | C | PENDING |  |
| `components/coaching/source-summary-card.tsx` | C | PENDING |  |
| `components/coaching/teach-card.tsx` | C | PENDING |  |
| `components/coaching/voice-note.tsx` | C | PENDING |  |
| `components/marketing/how-it-works.tsx` | C | PENDING |  |
| `components/papers/export-actions.tsx` | A | PENDING |  |
| `components/papers/hand-graded-export-actions.tsx` | A | PENDING |  |
| `components/papers/paper-chat-bridge.tsx` | bridge | PENDING |  |
| `components/papers/paper-home.tsx` | A | PENDING |  |
| `components/skeleton/living-skeleton-views.tsx` | A | PENDING |  |
| `components/skeleton/skeleton-dock.tsx` | A | PENDING |  |
| `components/skeleton/skeleton-hand-edit.tsx` | A | PENDING |  |
| `components/stages/chat-log.tsx` | C | PENDING |  |
| `components/stages/chat/drafting-main-chat.tsx` | A | PENDING |  |
| `components/stages/chat/main-chat-chrome.tsx` | A | PENDING |  |
| `components/stages/chat/pau-grade-in-chat.tsx` | C | PENDING |  |
| `components/stages/chat/pau-grade-report-card.tsx` | A | PENDING |  |
| `components/stages/chat/voice-call-overlay.tsx` | A | PENDING |  |
| `components/stages/drafting/drafting-stage.tsx` | C | PENDING |  |
| `components/stages/flow-checks/flow-check-flag-panel.tsx` | C | PENDING |  |
| `components/stages/loop/coaching-loop.tsx` | C | PENDING |  |
| `components/stages/loop/live-turns.tsx` | A | PENDING |  |
| `components/stages/loop/outline-chat.tsx` | C | PENDING |  |
| `components/stages/loop/realtime-voice.tsx` | A | PENDING |  |
| `components/stages/loop/skeleton-pau-handoff-chat.tsx` | C | PENDING |  |
| `components/stages/loop/stance-chat.tsx` | C | PENDING |  |
| `components/stages/source-hint.tsx` | C | PENDING |  |
| `components/stages/stage1/assignment-intake.tsx` | C | PENDING |  |
| `components/stages/stage1/chat-bubbles.tsx` | A | PENDING |  |
| `components/stages/stage1/chat-composer.tsx` | A | PENDING |  |
| `components/stages/stage1/upload-panel.tsx` | A | PENDING |  |
| `components/stages/stage1/welcome-back.tsx` | C | PENDING |  |
| `lib/ai-checker/claim-redirect.ts` | A | PENDING |  |
| `lib/ai/draftGuard.ts` | C | PENDING |  |
| `lib/ai/guard.ts` | A | PENDING |  |
| `lib/ai/research-cache.ts` | A | PENDING |  |
| `lib/assignment/ai-policy-notice.ts` | C | PENDING |  |
| `lib/assignment/can-start-parse.ts` | C | PENDING |  |
| `lib/assignment/missing-important.ts` | C | PENDING |  |
| `lib/assignment/parse.test.ts` | A test | PENDING |  |
| `lib/assignment/store-originals.ts` | A | PENDING |  |
| `lib/chat/turn-recorder.ts` | A | PENDING |  |
| `lib/coach/answer.ts` | A | PENDING |  |
| `lib/coach/effort.ts` | A | PENDING |  |
| `lib/coach/pau-prompt.ts` | A | PENDING |  |
| `lib/coach/welcome-back.ts` | C | PENDING |  |
| `lib/coaching/chat-log.ts` | C | PENDING |  |
| `lib/coaching/citation-coaching.ts` | A | PENDING |  |
| `lib/coaching/connectors.ts` | C | PENDING |  |
| `lib/coaching/exampleLeads.test.ts` | C test | PENDING |  |
| `lib/coaching/exampleLeads.ts` | C | PENDING |  |
| `lib/coaching/highlightReel.ts` | C | PENDING |  |
| `lib/coaching/introFormats.ts` | C | PENDING |  |
| `lib/coaching/leadBatch.ts` | C | PENDING |  |
| `lib/coaching/leadOffer.ts` | C | PENDING |  |
| `lib/coaching/leadPolicy.ts` | C | PENDING |  |
| `lib/coaching/lesson.ts` | C | PENDING |  |
| `lib/coaching/lessonLoop.test.ts` | C test | PENDING |  |
| `lib/coaching/locked-notes.ts` | C | PENDING |  |
| `lib/coaching/logicCheck.ts` | C | PENDING |  |
| `lib/coaching/logicRevision.test.ts` | C test | PENDING |  |
| `lib/coaching/logicRevision.ts` | C | PENDING |  |
| `lib/coaching/memoryPath.ts` | C | PENDING |  |
| `lib/coaching/memoryTriggers.test.ts` | C test | PENDING |  |
| `lib/coaching/memoryTriggers.ts` | C | PENDING |  |
| `lib/coaching/named-session.ts` | C | PENDING |  |
| `lib/coaching/namedSections.ts` | C | PENDING |  |
| `lib/coaching/outlineExport.ts` | C | PENDING |  |
| `lib/coaching/paragraphShapes.ts` | C | PENDING |  |
| `lib/coaching/probeLogic.ts` | C | PENDING |  |
| `lib/coaching/relevance.ts` | C | PENDING |  |
| `lib/coaching/searchLinks.ts` | C | PENDING |  |
| `lib/coaching/searchTerm.ts` | C | PENDING |  |
| `lib/coaching/section-job-model.ts` | C | PENDING |  |
| `lib/coaching/sectionRecap.ts` | C | PENDING |  |
| `lib/coaching/skeletonRow.ts` | C | PENDING |  |
| `lib/coaching/source-hints.ts` | C | PENDING |  |
| `lib/coaching/sourceCard.ts` | C | PENDING |  |
| `lib/coaching/sourceSummary.ts` | C | PENDING |  |
| `lib/coaching/summaryAudio.ts` | C | PENDING |  |
| `lib/coaching/teach.ts` | C | PENDING |  |
| `lib/coaching/thin.test.ts` | C test | PENDING |  |
| `lib/coaching/thin.ts` | C | PENDING |  |
| `lib/config.ts` | A | PENDING |  |
| `lib/demo/store.ts` | A | PENDING |  |
| `lib/drafting/anchors.test.ts` | C test | PENDING |  |
| `lib/drafting/anchors.ts` | C | PENDING |  |
| `lib/drafting/citation-coach-nudge.ts` | C | PENDING |  |
| `lib/drafting/coaching-sentence-meta.ts` | A | PENDING |  |
| `lib/drafting/coaching.test.ts` | C test | PENDING |  |
| `lib/drafting/draft-citation-coach-fetch.ts` | A | PENDING |  |
| `lib/drafting/example-language.ts` | C | PENDING |  |
| `lib/drafting/flags.test.ts` | C test | PENDING |  |
| `lib/drafting/flow-recheck.ts` | C | PENDING |  |
| `lib/drafting/framework.ts` | C | PENDING |  |
| `lib/drafting/ghost-structure.ts` | A | PENDING |  |
| `lib/drafting/hiddenPlan.test.ts` | C test | PENDING |  |
| `lib/drafting/hiddenPlan.ts` | C | PENDING |  |
| `lib/drafting/hiddenSignals.ts` | C | PENDING |  |
| `lib/drafting/leak.ts` | C | PENDING |  |
| `lib/drafting/ledger.test.ts` | C test | PENDING |  |
| `lib/drafting/ledger.ts` | C | PENDING |  |
| `lib/drafting/locked-notes-preserve.ts` | C | PENDING |  |
| `lib/drafting/locked-plan.ts` | C | PENDING |  |
| `lib/drafting/readback.ts` | C | PENDING |  |
| `lib/drafting/section-flow-check.ts` | C | PENDING |  |
| `lib/drafting/section-intents.ts` | C | PENDING |  |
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
| `lib/flow-checks/fix.ts` | A | PENDING |  |
| `lib/flow-checks/flag-sanitize.ts` | A | PENDING |  |
| `lib/flow-checks/flow-formatting-context.ts` | A | PENDING |  |
| `lib/flow-checks/formatting-stage.ts` | A | PENDING |  |
| `lib/flow-checks/formatting.ts` | A | PENDING |  |
| `lib/flow-checks/incremental-analysis.ts` | A | PENDING |  |
| `lib/flow-checks/open-plan.ts` | C | PENDING |  |
| `lib/flow-checks/paper-sentences.ts` | A | PENDING |  |
| `lib/flow-checks/paraphrase-overlap.ts` | C | PENDING |  |
| `lib/flow-checks/progress.ts` | C | PENDING |  |
| `lib/flow-checks/reading-backfill.ts` | A | PENDING |  |
| `lib/flow-checks/reading-details.ts` | C | PENDING |  |
| `lib/flow-checks/reasons.ts` | A | PENDING |  |
| `lib/flow-checks/session-view.ts` | C | PENDING |  |
| `lib/flow-checks/source-text.ts` | A | PENDING |  |
| `lib/flow-checks/types.ts` | A | PENDING |  |
| `lib/intake/reading-source-check-sync.ts` | A | PENDING |  |
| `lib/intake/source-text-storage.ts` | A | PENDING |  |
| `lib/papers/account.ts` | A | PENDING |  |
| `lib/papers/beta-bypass.test.ts` | A test | PENDING |  |
| `lib/papers/draft-resume.test.ts` | C test | PENDING |  |
| `lib/papers/draft-resume.ts` | C | PENDING |  |
| `lib/papers/draft-sections.ts` | A | PENDING |  |
| `lib/papers/load.ts` | A | PENDING |  |
| `lib/papers/local-draft.ts` | A | PENDING |  |
| `lib/papers/outline.test.ts` | C test | PENDING |  |
| `lib/papers/outline.ts` | C | PENDING |  |
| `lib/papers/persist.ts` | A | PENDING |  |
| `lib/papers/resume.ts` | C | PENDING |  |
| `lib/papers/section-sentence-save.ts` | A | PENDING |  |
| `lib/papers/section-text-hash.ts` | A | PENDING |  |
| `lib/papers/sentence-records.ts` | A | PENDING |  |
| `lib/papers/status.ts` | C | PENDING |  |
| `lib/papers/student-paper.ts` | A | PENDING |  |
| `lib/papers/use-draft-save.ts` | A | PENDING |  |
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
| `lib/pau-grade/grade-heuristic.ts` | A | PENDING |  |
| `lib/pau-grade/grade-paper-context.ts` | A | PENDING |  |
| `lib/pau-grade/history.ts` | A | PENDING |  |
| `lib/pau-grade/improvement-hint.ts` | A | PENDING |  |
| `lib/pau-grade/model-grade-prompt.ts` | A | PENDING |  |
| `lib/pau-grade/open-sections.ts` | C | PENDING |  |
| `lib/pau-grade/overall-reasoning.ts` | A | PENDING |  |
| `lib/pau-grade/section-texts.ts` | A | PENDING |  |
| `lib/pau-grade/seed-from-autosaves.ts` | A | PENDING |  |
| `lib/pau-grade/stale-grade.ts` | A | PENDING |  |
| `lib/server/ai-checker/bootstrap-claim.ts` | A | PENDING |  |
| `lib/server/flow-checks/attach-citation-coaching.ts` | A | PENDING |  |
| `lib/server/flow-checks/build-session-view.ts` | C | PENDING |  |
| `lib/server/flow-checks/paper-context.ts` | A | PENDING |  |
| `lib/server/flow-checks/persist-source-text-cache.ts` | A | PENDING |  |
| `lib/server/flow-checks/resolve-source-texts.ts` | A | PENDING |  |
| `lib/server/flow-checks/run-analysis.ts` | A | PENDING |  |
| `lib/server/flow-checks/run-formatting.ts` | A | PENDING |  |
| `lib/server/flow-checks/store.ts` | A | PENDING |  |
| `lib/server/ghost/store.ts` | A | PENDING |  |
| `lib/server/hiddenDraft/generate.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/guard.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/purge.ts` | C | PENDING |  |
| `lib/server/hiddenDraft/store.ts` | C | PENDING |  |
| `lib/server/paper-context/store.ts` | A | PENDING |  |
| `lib/server/papers/draft-sentences-store.ts` | A | PENDING |  |
| `lib/server/pau-grade/citation-audit-source.ts` | A | PENDING |  |
| `lib/server/pau-grade/deliverable-store.ts` | A | PENDING |  |
| `lib/server/pau-grade/generate-deliverable.ts` | A | PENDING |  |
| `lib/server/pau-grade/run-grade.ts` | A | PENDING |  |
| `lib/server/pau-grade/store.ts` | A | PENDING |  |
| `lib/server/readback/build.ts` | C | PENDING |  |
| `lib/server/readback/index.ts` | C | PENDING |  |
| `lib/server/skeleton/ghost.ts` | A | PENDING |  |
| `lib/session-events.ts` | A | PENDING |  |
| `lib/skeleton/build.ts` | A | PENDING |  |
| `lib/skeleton/live.ts` | A | PENDING |  |
| `lib/skeleton/living-model.ts` | A | PENDING |  |
| `lib/skeleton/living-nav.ts` | A | PENDING |  |
| `lib/skeleton/pau-handoff-coach.ts` | C | PENDING |  |
| `lib/skeleton/pau-handoff.ts` | C | PENDING |  |
| `lib/skeleton/replacement-sentence.ts` | C | PENDING |  |
| `lib/skeleton/sections.ts` | A | PENDING |  |
| `lib/skeleton/shape.ts` | A | PENDING |  |
| `lib/skeleton/tidy.ts` | C | PENDING |  |
| `lib/skeleton/use-skeleton.ts` | A | PENDING |  |
| `lib/stage1/assignment-draft.ts` | C | PENDING |  |
| `lib/stage1/chat-copy.ts` | C | PENDING |  |
| `lib/stage1/coaching-plan.ts` | C | PENDING |  |
| `lib/stage1/early-stance.ts` | C | PENDING |  |
| `lib/stage1/intake-resume.test.ts` | C test | PENDING |  |
| `lib/stage1/intake-resume.ts` | C | PENDING |  |
| `lib/stage1/interest-tags.test.ts` | C test | PENDING |  |
| `lib/stage1/interest-tags.ts` | C | PENDING |  |
| `lib/stage1/leads.test.ts` | C test | PENDING |  |
| `lib/stage1/leads.ts` | C | PENDING |  |
| `lib/stage1/local-position.ts` | C | PENDING |  |
| `lib/stage1/north-turns.ts` | C | PENDING |  |
| `lib/stage1/paper-context.ts` | A | PENDING |  |
| `lib/stage1/readback-reading-label.ts` | C | PENDING |  |
| `lib/stage1/reading-label.ts` | C | PENDING |  |
| `lib/stage1/reading-merge.ts` | A | PENDING |  |
| `lib/stage1/reading-status.ts` | C | PENDING |  |
| `lib/stage1/readings.ts` | A | PENDING |  |
| `lib/stage1/sheet-facts.ts` | C | PENDING |  |
| `lib/stage1/single-name.ts` | C | PENDING |  |
| `lib/stage1/source-capture.ts` | A | PENDING |  |
| `lib/stage1/spark.ts` | C | PENDING |  |
| `lib/stage1/starting-point.ts` | C | PENDING |  |
| `lib/stage1/story-angles.ts` | C | PENDING |  |
| `lib/stage1/story-reflect.ts` | C | PENDING |  |
| `lib/stage1/voice-count.test.ts` | C test | PENDING |  |
| `lib/stage1/voice-turn.ts` | A | PENDING |  |
| `lib/stage1/voice.test.ts` | A test | PENDING |  |
| `lib/stage1/voice.ts` | A | PENDING |  |
| `lib/stage2/fit-check.ts` | C | PENDING |  |
| `lib/stages/open-papers.ts` | C | PENDING |  |
| `lib/stages/outline-map.ts` | C | PENDING |  |
| `lib/stages/outline-voice.ts` | C | PENDING |  |
| `lib/stages/resume-section.ts` | C | PENDING |  |
| `lib/stages/section-lookahead.ts` | C | PENDING |  |
| `lib/stages/stance-intent.ts` | C | PENDING |  |
| `lib/voice/drafting-voice-transcript.ts` | A | PENDING |  |
| `lib/voice/flow-check-voice.ts` | C | PENDING |  |
| `lib/voice/realtime/client.ts` | A | PENDING |  |
| `lib/voice/realtime/flow-state.ts` | C | PENDING |  |
| `lib/voice/realtime/persona.ts` | A | PENDING |  |
| `lib/voice/realtime/relay.ts` | A | PENDING |  |
| `lib/voice/realtime/turns.ts` | C | PENDING |  |
| `lib/voice/speech.ts` | A | PENDING |  |
| `tests/unit/ai-checker-pr3.test.ts` | C test | PENDING |  |
| `tests/unit/ai-checker-pr361-fixes.test.ts` | C test | PENDING |  |
| `tests/unit/ai-checker-qa-378.test.ts` | C test | PENDING |  |
| `tests/unit/ai-policy-notice.test.ts` | C test | PENDING |  |
| `tests/unit/answers-latest.test.ts` | C test | PENDING |  |
| `tests/unit/assignment-card-facts.test.ts` | C test | PENDING |  |
| `tests/unit/body-map.test.ts` | A test | PENDING |  |
| `tests/unit/can-start-parse.test.ts` | C test | PENDING |  |
| `tests/unit/chat-intake.test.ts` | C test | PENDING |  |
| `tests/unit/chat-log.test.ts` | C test | PENDING |  |
| `tests/unit/chat-thread.test.ts` | C test | PENDING |  |
| `tests/unit/citation-article-search-ui.test.ts` | A test | PENDING |  |
| `tests/unit/citation-article-search.test.ts` | A test | PENDING |  |
| `tests/unit/citation-coach-nudge.test.ts` | C test | PENDING |  |
| `tests/unit/citation-coaching.test.ts` | A test | PENDING |  |
| `tests/unit/citation-interstitial-title.test.ts` | A test | PENDING |  |
| `tests/unit/citation-page-meta.test.ts` | A test | PENDING |  |
| `tests/unit/citation-pubmed-meta.test.ts` | A test | PENDING |  |
| `tests/unit/coaching-example-copy-guard.test.ts` | A test | PENDING |  |
| `tests/unit/coaching-loop-hooks.test.ts` | C test | PENDING |  |
| `tests/unit/coaching-question.test.ts` | C test | PENDING |  |
| `tests/unit/confirm-paste.test.ts` | C test | PENDING |  |
| `tests/unit/draft-box-reload.test.ts` | A test | PENDING |  |
| `tests/unit/draft-citation-coach-fetch.test.ts` | A test | PENDING |  |
| `tests/unit/draft-visit-status.test.ts` | A test | PENDING |  |
| `tests/unit/drafting-from-locked.test.ts` | A test | PENDING |  |
| `tests/unit/drafting-polish-257.test.ts` | A test | PENDING |  |
| `tests/unit/drafting-qa-p2-p3.test.ts` | A test | PENDING |  |
| `tests/unit/drafting-qa-walk.test.ts` | A test | PENDING |  |
| `tests/unit/drafting-stage-hooks.test.ts` | C test | PENDING |  |
| `tests/unit/drafting-voice-transcript.test.ts` | A test | PENDING |  |
| `tests/unit/early-stance.test.ts` | C test | PENDING |  |
| `tests/unit/edit-page-label.test.ts` | C test | PENDING |  |
| `tests/unit/ethos-narrow.test.ts` | C test | PENDING |  |
| `tests/unit/example-paste-guard.test.ts` | C test | PENDING |  |
| `tests/unit/export-flow-offer-ui.test.ts` | A test | DELETED | Only tested B gate code deleted in the narrow strip (export flow-offer / stage-shell progress). |
| `tests/unit/export-flow-offer.test.ts` | A test | DELETED | Only tested B gate code deleted in the narrow strip (export flow-offer / stage-shell progress). |
| `tests/unit/export-stage-colton.test.ts` | A test | PENDING |  |
| `tests/unit/flow-check-voice.test.ts` | C test | PENDING |  |
| `tests/unit/flow-checks-full-build.test.ts` | A test | PENDING |  |
| `tests/unit/flow-checks-stage.test.ts` | A test | PENDING |  |
| `tests/unit/flow-coaching-hints.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-review.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round4.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round5.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round6.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr291-round7.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr292-exact-qa.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr292-round5.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-pr292-round6.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-qa-cit129.test.ts` | A test | PENDING |  |
| `tests/unit/flow-format-qa-fixtures.test.ts` | A test | PENDING |  |
| `tests/unit/flow-open-no-citation-search.test.ts` | C test | PENDING |  |
| `tests/unit/formatting-pr383-fixes.test.ts` | A test | PENDING |  |
| `tests/unit/formatting-stage-colton.test.ts` | A test | PENDING |  |
| `tests/unit/incremental-recheck-regrade.test.ts` | A test | PENDING |  |
| `tests/unit/inline-edit-and-voice-warn.test.ts` | C test | PENDING |  |
| `tests/unit/intake-resume-complete.test.ts` | C test | PENDING |  |
| `tests/unit/intake-source-pdf-uploads.test.ts` | C test | PENDING |  |
| `tests/unit/interest-tags.test.ts` | C test | PENDING |  |
| `tests/unit/label-pin.test.ts` | A test | PENDING |  |
| `tests/unit/label-qa84.test.ts` | A test | PENDING |  |
| `tests/unit/label-stable.test.ts` | A test | PENDING |  |
| `tests/unit/later-stage-exit.test.ts` | C test | PENDING |  |
| `tests/unit/lead-offer-recap.test.ts` | C test | PENDING |  |
| `tests/unit/leads-voice.test.ts` | C test | PENDING |  |
| `tests/unit/length-not-sections.test.ts` | C test | PENDING |  |
| `tests/unit/lesson-header.test.ts` | C test | PENDING |  |
| `tests/unit/living-skeleton-sibling-trust.test.ts` | A test | PENDING |  |
| `tests/unit/living-skeleton-storage.test.ts` | A test | PENDING |  |
| `tests/unit/living-skeleton-ui.test.ts` | A test | PENDING |  |
| `tests/unit/loading-feedback.test.ts` | C test | PENDING |  |
| `tests/unit/local-draft.test.ts` | A test | PENDING |  |
| `tests/unit/lock-in-8979.test.ts` | A test | PENDING |  |
| `tests/unit/lockin-discussion.test.ts` | A test | PENDING |  |
| `tests/unit/main-chat-v3.test.ts` | A test | PENDING |  |
| `tests/unit/main-chat-voice.test.ts` | C test | PENDING |  |
| `tests/unit/missing-important.test.ts` | C test | PENDING |  |
| `tests/unit/narrow-reason.test.ts` | C test | PENDING |  |
| `tests/unit/northstar-stage1.test.ts` | A test | PENDING |  |
| `tests/unit/notsure-neutral.test.ts` | C test | PENDING |  |
| `tests/unit/open-papers.test.ts` | C test | PENDING |  |
| `tests/unit/outline-voice.test.ts` | A test | PENDING |  |
| `tests/unit/owner-dashboard.test.ts` | C test | PENDING |  |
| `tests/unit/paper-a-readback-n132.test.ts` | C test | PENDING |  |
| `tests/unit/paper-a-readback-n133.test.ts` | A test | PENDING |  |
| `tests/unit/paper-a-readback-n134.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-chat-hand-export.test.ts` | C test | PENDING |  |
| `tests/unit/pau-grade-chat-scroll.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-chunk1.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-deliverable-export.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-gating-citation.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-get-stale.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-hand-graded.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-incremental-fresh-notes.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-incremental-model.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-polish-265-267.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-pool-only.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-render-version.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-section-texts.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-stage.test.ts` | A test | PENDING |  |
| `tests/unit/pau-grade-story-angle.test.ts` | A test | PENDING |  |
| `tests/unit/pau-handoff-answer-route.test.ts` | A test | PENDING |  |
| `tests/unit/pau-handoff-coach.test.ts` | C test | PENDING |  |
| `tests/unit/pc28.test.ts` | A test | PENDING |  |
| `tests/unit/pc29-voice-client.test.ts` | A test | PENDING |  |
| `tests/unit/pc29-voice-onscreen.test.ts` | A test | PENDING |  |
| `tests/unit/pc29-voice-turns.test.ts` | A test | PENDING |  |
| `tests/unit/pc29b-followups.test.ts` | A test | PENDING |  |
| `tests/unit/pc29c-cutoffs.test.ts` | A test | PENDING |  |
| `tests/unit/pc29d-side-answers.test.ts` | A test | PENDING |  |
| `tests/unit/pc30-followups.test.ts` | A test | PENDING |  |
| `tests/unit/pc30-qa.test.ts` | A test | PENDING |  |
| `tests/unit/pc30-skeleton.test.ts` | A test | PENDING |  |
| `tests/unit/pc31-pau-upgrade.test.ts` | A test | PENDING |  |
| `tests/unit/pc31-qa-retest.test.ts` | C test | PENDING |  |
| `tests/unit/pc31-source-quality.test.ts` | C test | PENDING |  |
| `tests/unit/pc31-t213u.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-fit-check.test.ts` | C test | PENDING |  |
| `tests/unit/pc32-ghost-exposure.test.ts` | C test | PENDING |  |
| `tests/unit/pc32-polish-stage1.test.ts` | C test | PENDING |  |
| `tests/unit/pc32-polish.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-qa551.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-qa615.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-stage1-short.test.ts` | A test | PENDING |  |
| `tests/unit/pc32-voice-background.test.ts` | A test | PENDING |  |
| `tests/unit/pc38-qa94-95.test.ts` | A test | PENDING |  |
| `tests/unit/pc38-stage1-intake.test.ts` | C test | PENDING |  |
| `tests/unit/pc39-chunk3.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-qa-followup.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-qa110.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-qa112.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-qa114.test.ts` | C test | PENDING |  |
| `tests/unit/pc39-research-loop.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-stage1-voice.test.ts` | C test | PENDING |  |
| `tests/unit/pc39-t294.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-t299.test.ts` | A test | PENDING |  |
| `tests/unit/pc39-t302.test.ts` | C test | PENDING |  |
| `tests/unit/qa-0116.test.ts` | A test | PENDING |  |
| `tests/unit/qa-0306.test.ts` | A test | PENDING |  |
| `tests/unit/qa-0603.test.ts` | A test | PENDING |  |
| `tests/unit/qa-0702.test.ts` | A test | PENDING |  |
| `tests/unit/qa-0831.test.ts` | A test | PENDING |  |
| `tests/unit/qa-0937.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1021.test.ts` | A test | PENDING |  |
| `tests/unit/qa-103-probe-ui.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1038.test.ts` | C test | PENDING |  |
| `tests/unit/qa-111-stage1-crash.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1140-logic.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1140.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1148.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1208.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1225.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1408.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1431.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1443.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1535.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1546.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1600-tone.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1642.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1703.test.ts` | A test | PENDING |  |
| `tests/unit/qa-172-174.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1744.test.ts` | A test | PENDING |  |
| `tests/unit/qa-179-180.test.ts` | C test | PENDING |  |
| `tests/unit/qa-1853.test.ts` | A test | PENDING |  |
| `tests/unit/qa-1921.test.ts` | A test | PENDING |  |
| `tests/unit/qa-2008.test.ts` | C test | PENDING |  |
| `tests/unit/qa-2045.test.ts` | A test | PENDING |  |
| `tests/unit/qa-92a-minor.test.ts` | C test | PENDING |  |
| `tests/unit/qa-api-contracts.test.ts` | C test | PENDING |  |
| `tests/unit/qa-followups-0901.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n130-fixes.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n136-citation-coaching.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n137-draft-save.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n137-source-text.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n138-rapid-sentence-save.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n139-cadesky-source-route.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n148-intake-upload-attribution.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n149-intake-persist-attribution.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n150-p3-polish.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n151-flow-flags-dedupe.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n152-intake-polish.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n152-url-keys-sequence.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n153-intake-real-path.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n154-p3-polish.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n155-export-cites.test.ts` | A test | PENDING |  |
| `tests/unit/qa-n188-pau-grade.test.ts` | A test | PENDING |  |
| `tests/unit/qa-paste-grader-flow.test.ts` | A test | PENDING |  |
| `tests/unit/qa-paste-section-193.test.ts` | C test | PENDING |  |
| `tests/unit/qa-pau-flow-export.test.ts` | A test | PENDING |  |
| `tests/unit/qa-prod-60d.test.ts` | C test | PENDING |  |
| `tests/unit/reading-backfill-flow.test.ts` | A test | PENDING |  |
| `tests/unit/reading-source-check-sync.test.ts` | C test | PENDING |  |
| `tests/unit/ready-for-stance-copy.test.ts` | C test | PENDING |  |
| `tests/unit/realtime-client-reconnect.test.ts` | C test | PENDING |  |
| `tests/unit/realtime-relay.test.ts` | A test | PENDING |  |
| `tests/unit/realtime-stage1.test.ts` | A test | PENDING |  |
| `tests/unit/realtime-voice.test.ts` | A test | PENDING |  |
| `tests/unit/rename-job-keep.test.ts` | C test | PENDING |  |
| `tests/unit/roadmap-job-lines.test.ts` | C test | PENDING |  |
| `tests/unit/round4.test.ts` | A test | PENDING |  |
| `tests/unit/round5.test.ts` | A test | PENDING |  |
| `tests/unit/round5b.test.ts` | A test | PENDING |  |
| `tests/unit/round6.test.ts` | C test | PENDING |  |
| `tests/unit/round6b.test.ts` | C test | PENDING |  |
| `tests/unit/rules-0154.test.ts` | A test | PENDING |  |
| `tests/unit/screen-lines.test.ts` | A test | PENDING |  |
| `tests/unit/search-query.test.ts` | C test | PENDING |  |
| `tests/unit/section-and-title.test.ts` | C test | PENDING |  |
| `tests/unit/section-job-line.test.ts` | C test | PENDING |  |
| `tests/unit/section-paper-text.test.ts` | A test | PENDING |  |
| `tests/unit/sentence-storage-pc46.test.ts` | A test | PENDING |  |
| `tests/unit/sentences-reload-dedupe.test.ts` | C test | PENDING |  |
| `tests/unit/sentences-search.test.ts` | C test | PENDING |  |
| `tests/unit/sheet-facts.test.ts` | C test | PENDING |  |
| `tests/unit/signup-existing-account.test.ts` | C test | PENDING |  |
| `tests/unit/single-reply.test.ts` | A test | PENDING |  |
| `tests/unit/skeleton-fix.test.ts` | A test | PENDING |  |
| `tests/unit/skeleton-hand-edit.test.ts` | A test | PENDING |  |
| `tests/unit/skeleton-pau-handoff.test.ts` | A test | PENDING |  |
| `tests/unit/source-hints.test.ts` | A test | PENDING |  |
| `tests/unit/source-tiers.test.ts` | C test | PENDING |  |
| `tests/unit/stage-progress-race.test.ts` | C test | DELETED | Only tested B gate code deleted in the narrow strip (export flow-offer / stage-shell progress). |
| `tests/unit/stage23-gate-parity.test.ts` | C test | PENDING |  |
| `tests/unit/story-angles.test.ts` | C test | PENDING |  |
| `tests/unit/style-negation.test.ts` | A test | PENDING |  |
| `tests/unit/t204u-exact.test.ts` | C test | PENDING |  |
| `tests/unit/t204u-story.test.ts` | A test | PENDING |  |
| `tests/unit/teach-opening.test.ts` | C test | PENDING |  |
| `tests/unit/topic-phrase.test.ts` | C test | PENDING |  |
| `tests/unit/transcript.test.ts` | C test | PENDING |  |
| `tests/unit/unlimited-access.test.ts` | C test | PENDING |  |
| `tests/unit/unsure-teach-ask.test.ts` | A test | PENDING |  |
| `tests/unit/voice-spark.test.ts` | A test | PENDING |  |
| `tests/unit/welcome-back-stage.test.ts` | C test | PENDING |  |
