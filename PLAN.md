# RetainWrite PLAN.md
## Source of Truth — Product Requirements & Operating Rules

The [North Star](docs/north-star.md) is the highest authority for all bots and for Cursor. This file holds product requirements and operating rules below it. If any document or prompt conflicts with the North Star, the North Star wins.

## Documentation Hierarchy
- **docs/north-star.md (the North Star)** is the highest authority. Every build choice, fix, Pau instruction and owner suggestion is checked against it first.
- **PLAN.md** holds product requirements and decisions, below the North Star.
- The **old stage specs** are historical reference for the pre-overhaul flow (`retainwrite-stage1-intake-spec.md` for Stage 1; `retainwrite-stage-specs.md` for Stages 2–6; `retainwrite-stage3-draft-spec.md` for drafting detail). They never override the North Star.
- **retainwrite-project-rules.md** governs agent behavior and operating procedure.
- **AGENTS.md** contains standing development instructions.
- All other docs are reference. If a genuine conflict exists, stop and escalate. Do not choose silently.

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## Stage Mapping
Product stages (this file §3) map 1:1 to code routes `/app/papers/[paperId]/stage/[n]` and `STAGE_LABELS` in `lib/config.ts`:

| Product stage | Code stage `n` | Label |
|---|---|---|
| Stage 1 – Intake | 1 | Intake |
| Stage 2 – Stance / Research Loop | 2 | Stance |
| Stage 3 – Outline | 3 | Outline |
| Stage 4 – Sources | 4 | Sources |
| Stage 5 – Drafting | 5 | Drafting |
| Stage 6 – Revise | 6 | Revise |

**Known mismatch:** `retainwrite-stage3-draft-spec.md` titles drafting as “Colton’s Stage 3” (`stage3-draft`); that is product/code **Stage 5 – Drafting**, not Stage 3 Outline.

**Superseded:** Older Stage 1 voice-sample rules (word minimums, separate sample step/gate/checklist) are superseded by this file §9 / PC-32 — voice capture runs in the background. The Stage 1 ideas / starting-point question (t221u/t222u / PC-32) is superseded by t268u (Nov 29, 2026): Stage 1 is assignment capture, a clear summary, and a single Begin coaching button. The research conversation starts after that, in Stage 2. A philosophy appendix that places DISSECT at the end of Stage 1, or that puts search only in later stages, is superseded by t268u + t294u + t295u: Stage 2 opens on the roadmap, then section-by-section research and lock, then drafting from the skeleton. The six-stage student path (Outline, Sources, Revise as required stops) is not the locked portal.

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## Stage order after Stage 3 drafting (Colton, Dec 8, 2026)

Colton’s **Stage 3** means drafting from locked ideas — product/code **Stage 5 – Drafting** (see Stage Mapping above), not Stage 3 Outline.

1. **Sentence-storage data prerequisite** — Ordered sentence records, a sentence-to-source-idea link, and used ideas stay recoverable. This is a **holding-pen** item, ready to issue.
2. **Flow checks** — Scoped below. It is the **immediate next build after the data prerequisite**.
3. **Pau’s Grade** — Scoped via QA acceptance criteria. It is **NEVER** recommended or surfaced until Flow checks is complete. Students can manually request it anytime, but the app does **not** prompt for it before Flow checks. It includes the citation audit nugget below.
4. **AI check** — Comes after Pau’s Grade in the path. It currently exists only as the standalone **`/ai-checker`** page and needs to be integrated into the paper flow.
5. **Formatting** — Parked, with its own future interview. Note that **automatic formatting and citations are now the last step OF Flow checks**. That is distinct from this parked Formatting stage, which is about deeper formatting control.
6. **Export** — PDF, Word, and copy-pasteable text, format-flexible by rubric.
7. **Living Skeleton UI** — Parked with Design, after the data prerequisite.
8. **Grade-delivery email** — Parked. **My Papers** first.

**Factual note (code today, Dec 8, 2026):** A first Flow checks version and Pau’s Grade already ship on `main` (e.g. merged [PR #248](https://github.com/coltonarron42-sketch/retainwrite/pull/248) and follow-ons). That does not change the **build order** above: sentence-storage data first, then the full Flow checks scope below, then Pau’s Grade per QA criteria with gating intact.

## Flow checks scope (full build-out)

Flow checks is a **proofing pass** after drafting completes (body sections, then intro, then conclusion, ending at the last sentence of the conclusion). Pau has already analyzed the paper and surfaces each flag one at a time, like Word’s spell/grammar checker. Each flag shows the flagged spot with surrounding sentences for context. The default is a short reason matched to the flag type: a transition flag gets a transition suggestion, and a concept flag gets “consider how we could write it” framing. She expands only if the student asks or the flag demands it. She never rewrites the student’s sentence. The student fixes or skips, and Pau advances automatically, with no extra confirm button. If the student leaves mid-pass, they resume at the next open flag. When the flags run out, Pau declares the paper flow-clean and moves to the next stage, with no rehashing of fixes already made.

Flow checks covers: transitions between sentences and sections, logic fit, repeated ideas, choppy order, the intro promise matching the conclusion, and each section linking back to the thesis.

**Last step of Flow checks — automatic formatting and citations:** after the proofing pass, Flow checks triggers formatting and citation insertion as its final step. Pau asks “Ready for correct formatting?” The student confirms, then the system automatically applies the rubric’s required format (APA, double spacing, Times New Roman, or whatever the assignment specifies), inserts in-text citations from the saved citation data, generates the bibliography/references page, and creates the title page. All of this is done for the student based on the saved citation data.

## Pau’s Grade citation audit

Pau’s Grade always reviews citations as a **second check** of the work Flow checks did. It flags any in-text citation not listed in the bibliography, and any bibliography entry with no in-text reference. This is part of Pau’s Grade’s audit pass, not a separate stage.

## Governing principle

Pau gets the **role, duty, and understanding of each section** as a guiding light, with full autonomy inside it. The single hard line: **Pau never writes the student’s paper.** All stage specs are role-and-outcome descriptions, not mandatory dialogue scripts.

## North Star (approved by Colton, Dec 14, 2026)

The North Star lives in [docs/north-star.md](docs/north-star.md). It is the guiding reference for every build choice and outranks this file. Read it first. The previous North Star text (Nov 24, 2026) is archived in [docs/archive/north-star-2026-11-24-superseded.md](docs/archive/north-star-2026-11-24-superseded.md) and is historical only.

**Source order (t302u).** Leads and researched pages use the student's own materials first, then scholarly pages (journals, PMC, arXiv, ERIC, DOAJ, DOI, university or government reports), then the open web. News stays allowed and ranks after scholarly pages. A lead is a real page or their uploaded text, with a short summary. Search directions stay a soft aside, not a fake source card. Aggregator homepages are not the cited page.

## 1. Product Goal
Help students write better papers by coaching them through a structured process so they learn and retain the material. The AI never writes the paper for them.

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 2. Core Non-Negotiables
- Student owns every sentence.
- One section at a time. A question is optional.
- Teach-then-ask on every concept.
- Assignment upload and parsing happens before any coaching questions.
- Progress saves on every submission and on pause. Signed-in users can leave and resume.
- Logic checks give feedback or strong warnings, never hard stops.
- Visual design and copy must feel calm, clear, and student-friendly (not generic SaaS).

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 3. Pages & Primary Job of Each
- **Homepage** — Explain the open path: assignment, roadmap, one section at a time, then a draft from locked ideas. Clear "Start free paper" CTA.
- **Pricing** — $0 first paper (no card), $9 single, $15 for 3, optional $1.99 audio. Emphasize no subscription.
- **Auth (Sign up / Log in)** — Simple email + password. Clear "Continue in demo" path that warns progress may be lost.
- **Papers Dashboard** — List of papers with resume point for each.
- **Stage 1 – Intake** — Upload the assignment (prompt, rubric, template, required sections, page length, citation style, professor files). Clear summary of the paper's sections, then one Begin coaching button (Colton t268u, t297u). No interview, no previous-paper upload, no writing sample, no word-count gate. Paper-related work is never hard-gated.
- **Stage 2 – Stance / Research Loop** — Roadmap first (each section and its job, from stored assignment facts; a proposal when the sheet names none). Then one section at a time: teach what it needs, probe or accept their idea, lock the idea. Real source summaries show up in the chat when they ask, are confused, or want context. They are not a card wall after a normal idea. Light logic checkpoint (warn, continue anyway, never a hard stop). A later section can be worked. Last lock returns to My Papers, Ready. (Colton t268u + t294u + t295u + t297u.)
- **Stage 3 – Outline** — Not the student portal. Legacy papers may still open the old outline chat. The locked flow drafts from the skeleton: Edit this section.
- **Stage 4 – Sources** — Not in the student flow. Leads are handled inside Stage 2.
- **Stage 5 – Drafting** — From the skeleton, Edit this section. One locked idea at a time. Teach the job of the next sentence, offer labeled example phrasing that is never inserted into the draft or the export, student writes, light logic check, flags only. No word-count hard stop. Zoom out to the whole skeleton. Export Word/PDF of student text.
- **Stage 6 – Revise** — Not in the student flow.
- **AI Checker** (`/ai-checker`) — Standalone tool. Student pastes text, gets signal-strength scores (not "AI likelihood"). Free preview + email unlock for full report.
- **Blog** — Later. Not in first build.
- **Admin** — Passcode creation for free unlimited access (testing and Angie).

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 4. Main User Journey (Happy Path)

**Current (Dec 8, 2026):** Land → Start free paper → Sign up or demo → Upload assignment → Summary → Begin coaching → Stage 2 roadmap → Section-by-section research and lock → My Papers (Ready) → Edit this section, sentence by sentence from the locked ideas (drafting) → **Flow checks** (proofing pass, then automatic formatting and citations) → **Pau’s Grade** (with citation audit) → **AI check** → **Export** (PDF, Word, copy-pasteable text).

**Superseded (happy-path ending, through Nov 30):** Land → Start free paper → Sign up or demo → Upload assignment → Summary → Begin coaching → Stage 2 roadmap → Section-by-section research and lock → My Papers (Ready) → Edit this section, sentence by sentence from the locked ideas → Export. That drafting-then-Export ending is superseded by **Stage order after Stage 3 drafting (Colton, Dec 8, 2026)** above (drafting → Flow checks → Pau’s Grade → AI check → Export).

## 5. Out of Scope for Now
- Full blog publishing system
- Advanced analytics
- Native mobile apps
- Multi-language
- Hard age verification beyond existing checkbox + disclosure

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 6. Bot Operating Rules (Deep Skills)

### Paper Coach
- Treat this PLAN.md and the coaching philosophy as higher authority than any individual stage spec.
- Never expand scope. If a request adds a new page or major flow not listed here, flag it instead of building.
- Own the handoff format between stages.

### Research Bot
- Only produce evidence that changes a product decision.
- Return findings in a format that can be absorbed directly into this PRD.

### Marketing Bot
- Never write copy that contradicts the coaching philosophy.
- Treat Design System and locked page copy as final unless there is clear user or conversion data.

### RetainWrite QA
- Test against this PRD and the Design System, not just "does it crash."
- Only open issues on pages that have been declared visually complete.
- Prioritize issues that break one-frame-at-a-time or student-owns-the-sentences above all others.

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 7. Build Process Going Forward
1. Freeze automated QA → Coder loops on incomplete pages.
2. You + Strategist lock Design System and core copy.
3. Coding bot builds one page or major feature at a time against this file.
4. QA is called only after a page is visually and functionally complete.

## 8. Design System — Editorial-Warm

**Direction:** Warm, minimal, scholastic. Think a quiet library or a well-kept notebook — calm, confident, never shouting. Inspired by Apple's restraint and Notion's warmth. Not dark-neon, not flat corporate, not busy.

### 8.1 Color Palette
- **Background (page):** `#FAF7F2` — warm off-white, like aged paper. Never pure white.
- **Background (cards/panels):** `#FFFFFF` — pure white, used only for elevated surfaces sitting on the warm page.
- **Text (primary):** `#1C2B2D` — deep ink, near-black with a slight green cast. High contrast, easy to read for long sessions.
- **Text (secondary):** `#5C6B6E` — muted slate for supporting labels, captions, helper text.
- **Text (tertiary/disabled):** `#9AA5A8` — light gray for placeholders and inactive states.
- **Accent (primary):** `#C4785A` — muted terracotta. Used ONLY for primary buttons, active states, and key highlights. One accent, used sparingly.
- **Accent (secondary):** `#7A9E7E` — soft sage. Used for success states, progress indicators, positive feedback moments.
- **Accent (warning):** `#D4A017` — warm amber. Used for logic-check warnings and the anonymous-user progress-loss banner.
- **Accent (error):** `#C0392B` — restrained red. Used only for true errors and the red-alert logic checkpoint.
- **Border/divider:** `#E8E2DA` — soft warm gray. 1px, low contrast.

### 8.2 Typography
- **Headlines:** `Fraunces` (Google Fonts, serif, variable weight 400–700). Scholastic, literary, warm. Use for page titles, stage names, and section headers.
- **Body:** `Source Sans 3` (Google Fonts, sans-serif). Humanist, highly legible at small sizes. Use for all body text, questions, and coaching prompts.
- **Mono/code:** `JetBrains Mono` — only for technical strings, code, or raw pasted content.
- **Scale:** 16px base. Headlines: 32px (h1), 24px (h2), 20px (h3). Body: 16px. Small/caption: 13px. Line height 1.6 for body, 1.2 for headlines.
- **Max content width:** 680px for reading text. Wider layouts (dashboards, cards) may use up to 1100px with a centered column.

### 8.3 Spacing
- Base unit: 8px. All spacing is multiples of 8.
- Page padding: 48px vertical, 24px horizontal (mobile), 64px horizontal (desktop).
- Section gaps: 64px between major sections on a page.
- Card padding: 32px.
- Element gaps within a card: 16px.
- Generous margins everywhere. If it feels cramped, double the space.

### 8.4 Layout & Components
- **One frame per screen.** A single question, prompt, or content block dominates. No competing elements.
- **Ghost skeleton:** A faint, non-interactive outline of the full paper floats in the background (low opacity, ~8%) during Drafting and later stages. Clicking it opens a review overlay; it never blocks the active frame.
- **Milestone pop-up:** When a stage section completes, a brief overlay shows the growing paper outline with clickable section chips. "Ready for [next stage]?" with a Review option and a Continue option.
- **Buttons:** Primary — terracotta background (`#C4785A`), white text, 8px border radius, soft shadow (`0 2px 8px rgba(196,120,90,0.25)`), 48px min height for touch. Secondary — white background, terracotta text and 1px border, same radius. Ghost — no border, terracotta text, underline on hover.
- **Inputs:** White background, 1px warm-gray border, 8px radius, 16px padding, 48px min height. Focus ring: 2px terracotta, offset 2px.
- **Cards:** White background, 1px warm-gray border (or no border with soft shadow `0 1px 4px rgba(28,43,45,0.06)`), 12px radius.
- **Progress indicator:** Thin sage bar or simple step counter. Never a busy multi-colored stepper. Inside a paper it is a slim horizontal row (see section 9), never a sidebar list.
- **Logic-check states:** No flag = quiet sage checkmark. Light feedback = amber note. Strong pushback = amber banner with the claim restated. Red alert = terracotta banner, continue-anyway is a secondary button, never hidden.
- **Anonymous banner:** Amber background, warm amber text, appears at top of demo sessions: "Progress won't be saved. Create a free account to save and resume anytime."

### 8.5 Copy Rules
- Short sentences. Plain words. Lead with benefit before feature.
- Headlines state the outcome, not the mechanism. "Your paper, your words, every step" not "AI-powered writing assistance platform."
- One idea per sentence. No jargon. No exclamation points in body copy.
- Button text is a verb + object: "Start free paper," "Upload assignment," "Confirm section."
- Coaching prompts are warm and specific, never clinical. "What pulled you to servant leadership?" not "Please elaborate on your choice."
- Error messages name the problem and the next step. Never blame the user.

### 8.6 Motion
- Minimal. 150–200ms transitions on hover and focus only.
- No autoplay, no parallax, no decorative animation that delays content.
- Page transitions: simple fade, 200ms.
- Skeleton loaders use the warm-gray shimmer, never spinners alone.

### 8.7 Accessibility
- WCAG 2.1 AA minimum. Text contrast 4.5:1 against backgrounds.
- All interactive elements keyboard-navigable with visible focus rings.
- Respect `prefers-reduced-motion`.
- Form labels always visible, never placeholder-only.

> **Historical, pre-overhaul.** This section describes the earlier staged flow. Where it conflicts with the [North Star](docs/north-star.md), the North Star wins. Kept for reference only.

## 9. Pau Conversation Model (added Nov 22, 2026 per Colton)
Pau should feel like a present coach, closer to how Grok talks than a series of separate text messages.
- **One reply per turn.** Each Pau turn is ONE continuous message block (paragraphs inside it are fine; it may stream in). Never several stacked bubbles saying one thing. This includes the greeting + first question, the assignment read-back + confirmation question, an offer + its choices, and Pau's reply to a choice. Reloaded history renders the same way.
- **Natural replies, no "Fix something".** After the read-back the student just replies in the same chat input ("looks good", "do you need my due date?", "it's actually 1500 words, due Dec 3"). Pau classifies the reply (confirm, question, correction, extra info). Corrections update the extracted fields and Pau re-confirms in one reply. Pau never advances on an ambiguous reply. The student's own words are kept verbatim. Stage gates still apply.
- **Light progress (superseded chrome, t301u).** There is no stage-marker bar and no six-stage list. The student sees the section they are on.
- **Voice.** When Voice is on it works on mobile (unlocked by the student's tap), stays on, and reads only Pau's own words, never source text or the student's words.
- **Unclear replies get a real clarifying question.** "hmm maybe" is answered with a question that re-asks and offers a way forward ("No worries. Does anything in there look off, like the length, due date or sources? Or tell me “looks good” and we'll start."). It never advances.
- **Corrections overwrite everywhere.** A corrected field replaces the old value in the whole recap (a single "1,500 words" replaces a 1,200–1,500 range). Due dates are read back with a year (the next upcoming occurrence). Read-backs are full sentences ("This is for ENG 101 with Prof. Dana Ruiz: a …"), and the citation style stays specific (MLA 9, APA 7).
- **Offers fold into the current reply.** The hesitation offer, its choices and Pau's answer are a soft last paragraph inside the current question's bubble, never a second bubble.
- **Reloads are silent.** A reload never re-reads old bubbles; only a NEW Pau turn (after the student taps, types or speaks on this page load) is spoken.
- **Sources and examples.** Pau introduces them in her own voice, then shows clickable search links (articles, news, videos) in the same reply; never made-up articles. She never reads source content as if she were the source; voice reads only her intro. The research-leads card follows this pattern.
- **Same chat-style input in Stages 2 and 3 (historical six-stage wording).** The current portal is the roadmap, then one section, then drafting from locked ideas. Older text below described Stance and Outline as required stages, a slim six-stage progress row, and gates that blocked Sources. That list is not the current path. One Pau turn at a time still holds: teach, the probe, a source only when they ask, the lock, and a light logic note. The conversation is saved so a reload resumes it, and a typed reply is always the student's reply.
- **Requests are not notes.** Everything the student types in Stages 2–3 is classified first (model, with a rule fallback): content for the paper, a request to the coach ("ask me some probing questions"), or a question to Pau ("what do you mean?"). Requests and questions get her answer inside the current reply and are never saved as a note, checked by the logic check or prefilled into the outline.
- **Taps are not the student's words.** A tapped choice or lead shows as a small "Picked: …" chip, never as a student bubble. Only what the student typed or said appears as their message.
- **Relevance first.** The logic check first asks whether the claim answers the prompt and names a mismatch ("This doesn't answer the question your prompt asks: …") before any other critique. "Continue anyway" is acknowledged, and the section stays flagged in Stage 3.
- **Barge-in.** On a voice call, tapping Send or "Talk now" while Pau is talking stops her and takes the student's input. Otherwise listening stays paused while she talks (echo protection).
- **Short Stage 1 (superseded in part by t268u, t297u, t299u, t301u).** Current path: gather the assignment, show a clear summary from what the materials state (never an invented requirement), and Begin coaching. There is no ideas interview, story angle, early take, or writing sample, including on older and demo papers. The ghost script stays server-only and is never quoted or paraphrased. The sentence that older papers keep the old flow is superseded.
- **Stage 2 FIT CHECK (Colton t227u).** When a stance note names a style and a leader, Pau checks once per pair whether the leader has good, well-documented support for that style (a short table of well-documented pairs first, else one fast verdict using the ghost's research titles). Solid: one affirming line, then on. Weak or random: brief kind feedback, the concept re-grounded in plain words (labelled general background), 1-2 better-fitting examples from the table, and theirs to keep: never overruled, their note unchanged, nothing locked without them. Unsure: says so and labels it general background (R2). The fit lines never ask a question (R1: the step's own ask is the one question). `lib/stage2/fit-check.ts`, `POST /api/papers/[paperId]/coach/fit`. Fires (QA 4:57 PM) once on Stage 2 entry when the pair is already known from Stage 1 (ideas, or an older pick), inline right after the "Earlier you picked…" opener and before the Intro lesson, and again only when a later Stage 2 note introduces or changes the pair. Each result is kept server-side (`server:fit_checks`), so a reload shows the same lines without a new check. Stage 1 ideas: a terse concrete idea ("Elon Musk, servant leadership") is summarized back and confirmed, never drilled; a yes/no/confirm phrase is never stored as idea content (`isConfirmOnly`); no ideas yet gets "That's totally fine, we'll find one together in Stage 2." (no reflection, no praise); the wrap-up ends on the Start Stage 2 button, not a question.
- **Ghost gate tuning (PC-32 QA 5:15 PM).** The output gate blocks real leakage, not generic wording. Only distinctive ghost runs count: 5-word runs that also appear in the assignment, brief, readings/sources context, or the student's own messages and notes are excluded, as are stock coaching phrases, runs that are mostly stopwords, and runs made only of everyday topic words (styles, team, change, vision...). Blocks on any distinctive 8-word run, on 2+ distinct distinctive 5-word runs (one copied stretch counts once), or on a near-copy of one ghost sentence. On a block, coach/answer retries once asking for different, plain conversational words (no paper-like prose); the empty fallback is used only if the retry is blocked too. Logged as `[coach-answer] {ghostBlocked, gate:{rule,hits5,hits8}, regen:{ok,rule,hits5,hits8}}`. `lib/ghost/script.ts` `ghostLeakCheck`, `tests/unit/pc32-ghost-gate.test.ts`.
- **Ghost gate, own-leader facts (PC-32 QA 5:33 PM).** "How did Sam Walton show servant leadership?" got a vague answer: the first draft shared 8-word runs with the ghost's own Walton FACT sentences, so it was blocked, and the retry ("no paper-like prose") came back generic. Now the gate protects the ghost's ARGUMENT (thesis and claim sentences: because, therefore, most effective, proves...) with the 8-word / 2×5-word / near-copy rules; its plain fact sentences are only protected against being reproduced (a distinctive 12-word run, or a sentence taking ≥ 85% of ≥ 10 novel content words from one AND covering ≥ 70% of it). Runs made only of everyday topic words plus the student's own terms (their question and notes: leader, style) never count. The retry asks for concrete facts about the leader (paper_context or labelled general background, never invented), not thesis or paper sentences, and the hidden guidance says the same. Stage 1 idea acks paraphrase as a clean phrase ("Got it. So you're thinking about Sam Walton as an example of servant leadership."), never raw text spliced in (same rule as #76), and no "Ooh, I like that".
- **Content answers: readings vs background, one ask (PC-32 QA 5:51 PM).** A content answer has two separate parts: (a) what the readings actually say, only from the reading key points/text in paper_context, never a reading credited with a claim it doesn't make, never the student's leader tied to an author unless that reading names them, and skipped when no reading is relevant; (b) facts about the leader, always under "From general background (check before citing):". The model returns them apart (`paras` + `background`); a post-check (`shapeContentAnswer`) drops a sentence crediting an author whose reading text isn't in the context, drops one tying the leader to an author whose reading doesn't name them, and moves stray leader facts under the label. Every coach answer keeps exactly ONE question, last (`oneQuestion`: earlier questions dropped, a stacked "…, and which…?" keeps its first ask). Write-it-for-me requests for any part (intro, body, conclusion, thesis, paragraph, sentence; "just give me the intro paragraph") get the thesis-style decline ("That part's yours to write…") with one question and no recap, on both the intent path and coach/answer. No "Back to your …" / "When you're ready…" tag when her last line already asks. The Stage 2 recap names the leader from the Stage 1 idea when the decision only says "he", and styles read lowercase mid-sentence ("servant leadership").
- **Structured content answers (PC-32 QA 6:15 PM).** Mode "answer" returns JSON `{explain, readingPoints:[{text, readingId}], leaderFacts:[...], question}` (`COACH_ANSWER_STRUCTURED`, rendered by `shapeStructuredAnswer`). The paper's readings (assigned on the sheet, summarized, uploaded or missing) get ids (`readingCatalog`); a reading point with an unknown id is dropped, and the rest render unlabelled as "From your Goleman article: …" / "From your Northouse chapter: …" (assigned readings are READINGS, never background; an author claim in leaderFacts on a non-leader question moves to its reading). leaderFacts render under "From general background (check before citing):" and are checked per item: an author/reading clause is cut, and the fact is dropped only if nothing concrete is left. A leader question with no leader facts retries once for 2-3 concrete facts; still none → "I don't have solid facts about X…" plus where to look, never invented. ONE question that fits ("Which of those…" only after 2+ items). Never their thesis stated for them ("Your paper will argue…" is dropped; say "You picked…"). Shared write-it-for-me detector (intro, body, conclusion, paragraph, thesis, sentence, "…about X", "write … for me") → the warm "That part's yours to write…" line with one fitting question ("What's the one thing you want that body paragraph to show about Walton?").
- **Voice capture runs in the background (Colton t219u, Nov 25, 2026; PC-32).** The student's voice, tone and language are learned quietly from everything they write or say, in every stage (Stages 1–3 today: every Stage 1 answer, every Stage 2/3 note, answer and chat message in their own words; never pasted assignment text, taps, or Pau's words). It is never a Stage 1 task, question, gate, checklist item, progress meter or note: no "writing sample" step, no word minimum, no "I have less of your voice" line. Stage 1 is only assignment capture, the summary, and Begin coaching. The existing style_profiles (per paper) and voice_profiles (per user) rows are refreshed from the accumulated answers after each Stage 1 answer, on Stage 1 complete, on Stage 2/3 session saves (throttled) and on each stage move; anything that used the old sample falls back to the accumulated answers. Older papers that already answered the retired voice questions keep them in their history. Coaching-only and R1–R5 are unchanged.
- **Voice turn-taking (Colton t194u, Nov 25; PC-29).** On a Grok Voice call: (1) her first ~1.5 s of every reply can't be cut, and after that only sustained talk (≥0.6 s of voiced sound across short word gaps, clearly louder than her echo) pauses her; the pause becomes a real interruption only when the transcript has real words, otherwise (noise, a cough, "um", an ASR "thank you") she carries on from the exact spot, and a noise-only turn never gets a reply. (2) A real interruption truncates her turn where the student stopped hearing it; she answers them first, then brings the unheard point back in a few words if it still matters. A dropped connection reconnects (resumption) and picks up the cut line. (3) One input channel at a time: while the student types (focused box with text or a recent keystroke; on the upload screen focus alone) the mic sends silence and the status reads "Typing — mic paused"; a spoken turn that ends while typing gets no spoken reply (its words still land in the box), and only one response is ever pending. (4) No repeats: a Variety rule and her last lines ride in her instructions, and an app-triggered line that repeats one she just said is dropped before it's heard. Tunables live in lib/voice/realtime/turns.ts (TURN_TUNING). (5) Stage 1 voice follows the screen (QA round 2): every on-screen prompt is said word for word by the app (force_message; the read-back card is the confirmation, so only its closing line is said; voice turned on mid-chat says the current prompt; the next prompt after a spoken answer is the app's copy), her own replies are short reactions, and any question of hers that isn't the on-screen one is cut before it's heard (her reaction still plays; xAI's copy is truncated to what was heard). When Stage 1 is done, voice says what it's waiting for and ends once the stance interview starts. (6) One source of Stage 1 prompts (QA round 3): the intake hands the call a prompt only once the on-screen line has held still (~0.9 s) with no brief call in flight (≤8 s) and its question is actually rendered on the page; until then the call is told there is no prompt (so no question of hers passes). The relay never says a prompt from a tool result, and a queued prompt the screen has replaced is dropped. Stage 1 ends only after the last decision save lands, and the Stage 2 opener waits (≤5 s) for the paper context, so it opens with "Earlier you picked …".
- **Logic tiers.** Severe ("Logic alert", "Continue anyway") is only for a claim that is off-topic (the model decides relevance first on every section; word overlap is the fallback) or contradicts itself. A personal example backing an opinion is normal: at most a gentle nudge ("One example is a great start; what else shows this?").
- **Append-only history.** Pau's answers to requests and questions are saved in the transcript, so they survive the next turn and a reload; after answering she gives a short follow-up instead of repeating the opening ask.
- **Quick lesson in Body only.** The lesson concept's Quick lesson appears in the Body, where the concept is applied; the Introduction and Conclusion don't carry a concept and go straight to the probe.
- **On-topic means the prompt's subject.** Specific details of the subject count as addressing the assignment (for a start-time prompt: 8:30, the bell, first period, starting later). When the relevance check says on-topic, the cruder word match never adds "doesn't yet speak to the assignment".
- **Sends are never dropped or doubled.** The box empties the moment a message is sent. A message sent while Pau is still replying is queued with a visible note and goes out on its own when she's done. One send is in flight at a time, and the same answer is never appended twice.
- **Pau, the character (locked by Colton, Nov 22 2:43 PM).** The official Pau is a soft light-brown/beige blob head with pink cat-eye glasses floating on it, simple dark eyes that fill the frames, and a tiny smile, on a cream background; clean flat style, one inline SVG used everywhere she appears (chat header, her turns). She blinks and glances occasionally (the eyes move inside the frames) and is completely still under reduced motion.
- **Presence.** Her face sits beside her turns, and at the top of each chat from tablet width up (one face on phones). While her voice actually plays, soft thin wavy lines (centered, about 60% of her turn) pulse around the turn being read, tied to real playback start/end events, and fade out over about 0.4s when she stops; nothing shows when voice is off or when no sound is playing. The lines are absolutely placed, so the input never moves.
- **Chat layout.** Pau's turns read as plain text beside her avatar, with no card border, shadow or box; the student's turns are a light right-aligned text block with a thin rule. The single-reply rule, chips, slim progress row and the 390px layout (no input jump) stay. On phones the composer is pinned to the bottom (fixed, safe-area inset, a matching spacer under the thread) and its status row has a fixed height, so replies, speech and status changes never move it; transient notes (mic blocked, queued) float above it as a toast.
- **Her voice.** Pau's words are read by server text to speech (xAI /v1/tts, same xAI key; PAU_TTS_VOICE picks the voice) through one <audio> element unlocked on the first tap, with the browser's Web Speech as the fallback. "Pau is talking", the waves and the mic pause follow real playback; if audio can't start, "Tap to hear Pau" appears. Her voice is younger and casual (Colton, Nov 22 4:00 PM): the default is set in lib/voice/tts-config.ts from xAI voices described as down-to-earth, easygoing or playful (castor, sirius, iris; ara before); iris is the default (friendly, upbeat, naturally charming, and in her register), at speed 1.05; the route can audition only those candidates. The TTS response names the voice that spoke (x-pau-voice). At 5:00 PM iris stays the default: it is the only candidate in a young female register with an upbeat, charming description; a slightly quicker speed is the one lever for comic timing.
- **Coming back (Colton, Nov 22 3:46 PM).** On a reload or a return, every chat (Stages 1–3) restores its history silently, scrolled to the bottom; nothing already shown is regenerated or read again (a per-paper marker, saved per user). If the conversation already has turns, she adds exactly one short, varied welcome-back line, speaks only that line when Voice is on, and waits for the student. A reload within 2 minutes of the last welcome adds none. The cooldown is per paper and stage. Her speech queue can only hold turns that arrive after a real student action on this visit (a reply, a choice, a step button) plus the welcome-back line (Colton 5:03 PM): restored history is never enqueued, whatever wakes the audio (mount, a late restore, another device's history, the Voice switch, Unmute, an unlock or "Tap to hear" tap). Read aloud on a turn plays only that turn, when tapped. After any mount or restore there is a hard hold (QA 5:44 PM): only the welcome line may be queued until it finishes playing or the student acts: a sent message, or a tap on a choice, chip or step button (QA 6:18 PM), so her reply to a choice is never dropped (about 8 seconds when no welcome is coming); toggles, unlock taps, Mute and blank clicks never end it. A tap on the dashboard never arms the reopened chat. Turns are idempotent: a stage or section intro already in the saved history (by section id) is never said again, chats render nothing until the restore completes, and a section's notes prefill the box once (a remount keeps what is in the box).
- **Personality (locked, Nov 22).** Really cool, positive and upbeat, sarcastic with a hint of funny. At most one light, kind quip per reply (many have none); she teases the situation (homework, deadlines, rubrics), never the student, and skips jokes on sensitive topics. Always helpful and on mission; coaching only, she never writes the paper. Every Pau-voiced model prompt shares this personality block, and the static copy follows it. Stage 2 deals quips from one per-paper pool, never repeating a line across sections; the first section opens with a first-section line ("Let's start with your introduction."), later ones hand off ("On to your body."). The one-quip limit is checked after generation for model replies too. Since 4:00 PM she sounds like a down-to-earth stand-up comic who's great at writing: younger, relaxed, conversational, never stiff or polished. Contractions, short sentences, plain words, no customer-service phrases; lib/coach/tone.ts checks the template copy. Since 5:00 PM (Colton) her style is a confident, quick comic: blunt but warm, a little self-deprecating, dry, conversational and a little cheeky (style only; she never imitates, quotes or names a real comedian). Her favorite target is herself ("I'd write it for you, but I'm legally a cartoon. You've got this."). Always clean and school-safe (students may be minors): nothing crude, sexual or edgy, never at the student's expense, no jokes on sensitive topics, at most one quip per reply, coaching only.
- **No repeated stock lines (QA Nov 22 4:42 PM).** Every line she says once per section (the probe ask, the leads intro, the confirm, the logic-check opener, the pass line, the moderate-flag title, the "your call" line) comes from its own per-paper pool of 8, dealt in order, so nothing repeats verbatim within a paper; the read-back carries one quip at most.
- **Student quotes are untouched.** A quote of the student's words keeps their own punctuation and is never given or moved a template '?'; Pau's question follows the quote ("You wrote “…” What makes you think that?"). Quotes are whole sentences, or trimmed with an ellipsis, never cut at a comma. Nothing is added inside the quote marks (no '.' the student didn't type). One framing rule: the first lead title opens with "You wrote “…”", later mentions say "your point".
- **Search terms read like research queries.** Each section's library search is a natural 2–6 word query from the model (fast model, low effort, strict JSON) built from the topic and that section's focus; the keyword builder is the fallback and never ends on filler ("about", "part", "best", "teen"). All sections' queries come from ONE request as soon as Stage 2 loads, cached per paper, so the leads show their final terms with no visible swap; the keyword builder stays as the fallback.
- **Stage navigation: past stages viewable, future stages soft-gated, data gates hard (Colton, Nov 23 3:13 PM).** A student can always open any finished stage (progress row, back link or URL) and see its saved work, read-only, with a "Back to Stage N" button; viewing never rewinds `current_stage` or the progress rows and never re-runs a finished stage's gates (intake complete is a no-op once a paper is past Stage 1). Opening a later stage never redirects or says "Stage locked": it shows a friendly message ("We need a bit more info from an earlier stage before we can start building here."; Stage 3: "In this stage we really start putting the whole project together. Get your Stage 2 info in and we can help make something incredible.") plus a look at the stage, with inputs and Pau inactive and nothing written. Every gated stage (2–6) opens with Pau's scripted turn: a 1–2 sentence overview of what happens there, then what we still need (naming the missing stage); on a Grok Voice call the same words are spoken once per visit as a scripted line (speak-only, no notes), never when voice is off or muted (lib/stages/soft-gate.ts). The data gates stay hard on the server: the progress route moves one stage at a time and 409s otherwise (Stance → Outline needs every section confirmed or skipped), autosave never writes the stage, and only the explicit student confirm actions advance a paper (lib/stages/gate-guard.ts).
- **Stage 1 on Grok Voice (superseded by t268u, t299u, t301u).** Voice on Stage 1 stays with the assignment summary. It does not run a 25-word early take, a 15-word story angle, an empty-answer gate, or a writing-sample question. Spoken words on the summary are the student's. She still does not write the submission.
- **Stage 3 on Grok Voice (Colton, Nov 23 9:17 PM).** Stage 3 Outline runs on the same relay, only while the paper is in Stage 3 (?stage=3 and current_stage 3). Same tools (get_flow_state, submit_answer with no text) and the same rules: coaching-only (she never words an outline line, topic sentence or reordering for them), persona lock, at most one quip, never the cartoon joke. Each spoken point lands in the outline box word for word as its own line (the untouched Stance-notes prefill gives way to their spoken outline; "Keep my notes" still uses the notes). submit_answer sends the box through the same path as typing: the intent check (requests and questions to Pau are answered, never saved), then the same outline save and thin-section gate. Saying exactly the on-screen choice ("keep my notes", or "skip for now" when there are no notes) is the same as tapping it; requests, jailbreaks and bare move-on words never join the box. Trailing move-on clauses ("that's my outline for this section", "let's move on") are said to her, so they are taken off the spoken line before it joins the box; a line that is only move-on words leaves the box as it was. Her own reply to the student's words never counts as an echo of them (so a spoken "keep my notes" isn't dropped). On the last step a strict yes (isQuickConfirm) is the same as tapping Continue to sources; nothing else advances. The old text-to-speech stays silent on a call in Stages 1–3.
- **Course material (Colton, Nov 23 11:46 PM; single switch MATERIAL_SOURCE_POLICY, default "smart").** Uploads come first. For a named well-known work she shares what she genuinely knows, clearly labeled as her own knowledge (never invented quotes, pages or chapter details), and uses web search for where it's legitimately available and what it costs (publisher, Amazon, open access; only real links and prices from results). She offers the options casually: buy it at the outbound seller link (no in-app purchase or payment, ever), a PDF, photos of each page, a paste, or a link. Never pirated or shady sources, never guesses; an unfindable reading gets an honest ask and no invented summary. Summaries are teaching content and never land in answer boxes.
- **Teach in Stages 1–3 (QA, Nov 23 11:37 PM; example language updated t295u).** She answers content and teaching questions (what a section is for, what a concept means) without writing the student's sentences. A labeled example of how a line like that can work is allowed and is never the student's sentence. Each section opens with its job. Praise matches quality, vague answers are pushed toward specifics once per section, the logic check names the concern and never blocks, and "idk" turns into the key points or options. No quip repeats across the paper.
- **Stage 1 advance check (QA, Nov 24 12:05 AM; superseded for every paper by t268u, then t297u and t299u, Nov 29–30, 2026).** Stage 1 is the assignment, a clear summary, and Begin coaching. There is no idea question, writing-sample gate, story angle, early take, or stance interview, including on older and demo papers. A resume never reopens those screens.
- Coaching only: Pau never writes the paper. Extraction must keep working.

---
Last updated: 2026-11-29

## Future: Pau Bot (do not start until Stage 3 is solid and coaching rules are locked)

Build a standalone Pau Grok Bot that delivers the same RetainWrite coaching workflow in conversational form for people already using Grok. It will be sold, advertised and backlinked from retainwrite.com. Follows the same [North Star](docs/north-star.md) as the app. Added Nov 21, 2026 per Colton. The older line that stages gate progress is superseded (t297u, t299u).

## Before real customers pay: Stripe tax code (added Dec 10, 2026 per Colton)

Checkout currently uses Stripe tax code txcd_10105001 (AI as a Service, cloud based, personal use), set through the Vercel env var STRIPE_PRODUCT_TAX_CODE as a placeholder so checkout doesn't fail. When real customers start paying, change it to the correct code for RetainWrite. Colton should talk with a tax professional to choose it. Note: Stripe advises against the generic General - Electronically Supplied Services code (txcd_10000000) for US sales.
