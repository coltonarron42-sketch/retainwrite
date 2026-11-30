# STATE

The locked student path on `pc39-stage2-research-loop` (t268u + t294u + t295u + t297u) is an open coaching chat: Stage 1 assignment and summary, Stage 2 roadmap then section research and lock, My Papers, and Edit this section. No word-count gates, no write-ahead block, no previous-paper upload. Off-task or inappropriate requests are still refused. The six-stage list below is the older snapshot, not that portal.

Snapshot of what is visible on `main` at
`871c55c6c2719588cf726926243c18093a305101` (squash-merge of #84, 25 Nov 2026,
7:40 PM America/Denver). This file records implementation status only. It is
not a product-requirements document. Product rules live in `PLAN.md` and the
stage specs.

## Verified functionality

Items below are present in that commit's code and have unit-test coverage in
the repo. This is not a claim of a live production QA pass.

- **Marketing and account surfaces.** Homepage, pricing, email/password auth
  (plus “Continue in demo”), papers dashboard, billing/checkout, and the
  standalone AI Checker route exist.
  — `PLAN.md` §3; `retainwrite-ai-checker-spec.md`; `app/page.tsx`;
  `app/pricing/page.tsx`; `app/login/page.tsx`; `app/signup/page.tsx`;
  `app/app/page.tsx`; `app/(marketing)/ai-checker/page.tsx`;
  `app/api/checkout/route.ts`
- **Six stage routes and navigation.** `/app/papers/[paperId]/stage/[n]`
  serves stages 1–6. Finished stages open read-only; later stages show a
  soft-gate; data gates stay server-side.
  — `PLAN.md` §9 (Stage navigation); `lib/stages/gate-guard.ts`;
  `components/stages/soft-gate-view.tsx`; `lib/config.ts` (`STAGE_LABELS`)
- **Stage 1 Intake (current short flow).** Assignment upload/parse/confirm,
  conversational read-back, optional idea, then Stage 2. New (north-star)
  papers have no Stage 1 voice-sample step, style/leader pick, story angle,
  early take, or spark offer. Reading labels are pinned in one module; every
  required reading gets a skeleton body (#84).
  — `PLAN.md` §3 and §9 (Short Stage 1; Voice capture);
  `retainwrite-stage1-intake-spec.md` (superseded voice-sample note);
  `tests/unit/pc32-stage1-short.test.ts`; `tests/unit/label-qa84.test.ts`
- **Stage 2 Stance.** Section-by-section stance interview, including the
  style/leader fit check.
  — `PLAN.md` §3 and §9 (Stage 2 FIT CHECK); `lib/stage2/fit-check.ts`;
  `tests/unit/pc32-fit-check.test.ts`
- **Stage 3 Outline.** Outline chat in the shared coaching loop; Grok Voice
  relay is wired for Stage 3.
  — `PLAN.md` §9 (Stage 3 on Grok Voice);
  `components/stages/loop/outline-chat.tsx`; `tests/unit/outline-voice.test.ts`
- **Stage 5 Drafting.** When `FEATURES.draftingMuscle` is on (it is, in
  `lib/config.ts`), the drafting stage component is used. The student-facing
  name is “Drafting”; the code route is stage 5.
  — `retainwrite-stage3-draft-spec.md`;
  `components/stages/drafting/drafting-stage.tsx`
- **Shared paper memory, skeleton, hidden ghost draft.** `paper_context` is
  stored and used by later text and the voice relay. The Skeleton is a
  full-screen view. A server-only hidden/ghost draft exists with an overlap
  gate (not shown to the student).
  — `PLAN.md` (North Star; Ghost gate); `lib/server/paper-context/store.ts`;
  `lib/server/skeleton/ghost.ts`; `tests/unit/pc32-ghost-gate.test.ts`;
  `tests/unit/pc30-skeleton.test.ts`
- **Grok Voice (Stages 1–3) and background voice capture.** Realtime relay
  (barge-in, mute, turn-taking) and quiet capture of the student's
  voice/tone/language from answers; the old Stage 1 voice-sample minimum is
  retired in code comments.
  — `PLAN.md` §9; `retainwrite-stage-specs.md` (superseded voice-sample note);
  `lib/voice/realtime/`; `tests/unit/pc29-voice-turns.test.ts`;
  `tests/unit/pc32-voice-background.test.ts`
- **Coach research path (PC-31).** The research-partner prompt, web research,
  and prose/grounding gates landed in #71 and remain on main.
  — `lib/coach/pau-prompt.ts`; `lib/coach/prose-gate.ts`;
  `tests/unit/pc31-pau-upgrade.test.ts`

## In progress

Open pull requests only (no other in-flight work is visible as an open PR):

- **#87** — Documentation only: Documentation Hierarchy and Stage Mapping at
  the top of `PLAN.md`. Head `f369ba663a761fc7d111c1fe7d333b6d37dc7342`,
  based on current `main`. GitHub reports it mergeable.
  — `PLAN.md`
- **#85** (`pc31-polish`) — QA should-fixes after #71: faster example-ask
  routing, essay-mill blocklist, broader queries, one question on research
  turns. Last updated before #79, #86, and #84 landed on `main`.
  — `PLAN.md` §9 (Sources and examples); `lib/coach/source-quality.ts`
- **#76** (`pc33-stage2-listening`) — Stage 2 listening mode (do not lock
  while the student is still exploring) and one option set per turn. GitHub
  reports `mergeable_state: dirty` against current `main`.
  — `PLAN.md` §3 (Stage 2)

## Known issues / blockers

- **#76 is not mergeable as-is.** GitHub `mergeable_state` is `dirty`
  (conflicts with current `main`).
  — PR #76; `components/stages/loop/coaching-loop.tsx`
- **Stage 4 Sources is a shell.** The loop comment says “presence only, no
  Stage 4 logic.” The page shows `ProductNotes` with search directions, not
  the full Stage 4 described in the product docs.
  — `PLAN.md` §3; `retainwrite-stage-specs.md`;
  `components/stages/loop/coaching-loop.tsx`
- **Stage 6 Revise is a thinner shell** than the product description
  (citation audit, flow, export). The current view is a revise heading,
  intro questions, a draft box, and a voice nudge.
  — `PLAN.md` §3; `components/stages/loop/coaching-loop.tsx`
- **Later-stage visual system.** `stage-shell.tsx` notes that Stage 1 is on
  the PLAN.md §8 Editorial-Warm system; later stages are not yet.
  — `PLAN.md` §8; `components/stages/stage-shell.tsx`
- **Naming mismatch (documented).** `retainwrite-stage3-draft-spec.md` is
  “Colton’s Stage 3” Drafting; the code route and `STAGE_LABELS` index
  remain Stage 5.
  — `retainwrite-stage3-draft-spec.md`; `lib/config.ts`
- **README drift.** `README.md` still mentions Google Cloud TTS Chirp 3 HD
  and a Stage 1 “voice gate.” Current PLAN/spec text specifies Grok Voice
  and no Stage 1 voice-sample gate.
  — `README.md`; `PLAN.md` §9; `retainwrite-stage-specs.md`
- **Standalone Pau Bot is explicitly not started.**
  — `PLAN.md` (Future: Pau Bot)
