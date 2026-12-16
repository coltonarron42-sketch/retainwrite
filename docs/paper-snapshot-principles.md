# PaperSnapshot principles

This document records the owner's decisions for the `PaperSnapshot` type contract in `lib/papers/paper-snapshot.ts`. Nothing in the app reads from `PaperSnapshot` yet; it is only a shared shape for upcoming work. The North Star (`docs/north-star.md`) remains the highest authority for every decision.

Contract version 6 (`contractVersion: 6`) is the current contract version.

## Decisions

1. **Export:** All contract types are exported so features can use them.
2. **Load status:** Empty, not started, and unavailable are kept distinct for paper content, assignment, conversation, Flow Check, and grade. Top-level paper content, Flow Check, and grade keep `SnapshotLoadStatus` (`ok`, `empty`, `not_started`, `unavailable`). Explicit `partial` availability (`SnapshotPartialLoadStatus`) is scoped to assignment, assignment components, conversation, and transitional legacy metadata (`SnapshotLegacyStatus`, which also includes `not_applicable`). Pau is given facts about what is missing, not scripts for what to say.
3. **Sentence ids:** Sentences use stable ids, and no temporary ids are invented. Sentences without ids stay readable, but sentence-specific actions do not target them; ids are added later only through a controlled migration.
4. **Fingerprint:** The fingerprint design is delegated to engineering and documented in the contract comments.
5. **Assessments:** Flow Check and grade results are tied to the academic inputs they actually evaluated. Validity is `current`, `outdated`, or `unknown`, and historical results without a fingerprint are `unknown`.
6. **Thesis:** There is no canonical thesis rule, and the derived thesis field is removed. Pau reads the student's argument from the paper itself and uses her judgment; there is no thesis lock or confirmation.
7. **Channel:** Conversation turns record the channel (`typed`, `voice`, `dictation`, or `unknown`). It is still one continuous conversation. Historically unreliable `"typed"` values are reported as `"unknown"` until Phase 3 reliable channel recording; explicitly stored `"voice"` and `"dictation"` values are trusted unless evidence establishes that they are unreliable.
8. **Note tone:** Older notes without a stored tone stay unspecified rather than having a tone invented for them.
9. **Revisions:** Earlier Skeleton versions stay available through the existing revision service (`shared_document:revisions`) and are not part of the snapshot.
10. **Title:** The snapshot uses the Skeleton title only, with no fallback to `papers.title` except through a verified migration or recovery decided separately.
11. **Fallback:** The legacy fallback is used only for verified legacy papers.
12. **Unreadable Skeleton:** An unreadable Skeleton is reported as `unavailable` with no silent substitution of legacy content. Pau may provide feedback and coaching based on the information available to her. She must recognize the limitations of missing information and never present an assessment as complete or authoritative when required inputs are unavailable. Formal assessments require the information necessary for their intended scope. Missing information must not unnecessarily prevent useful coaching. Preserve Pau's autonomy and judgment.
13. **Legacy and Skeleton:** Legacy data never supplements a paper that has a Skeleton. Content the student deleted stays deleted.
14. **Overlay and mirror:** The legacy overlay and legacy mirror are retired through a dependency-aware migration that starts with Flow Check fix writing to the Skeleton directly. A failed save is never shown as success.
15. **AI Check claim:** An AI Check claim will eventually create a Skeleton.
16. **Legacy migration:** Legacy papers are migrated to Skeletons through a controlled, verified migration, never as a side effect of a read.
17. **Flags:** Flags are tied to a stable sentence identity plus the content they analyzed. A flag without a reliable id never attaches to current writing; Pau judges whether the concern still applies. A matching sentence ID alone is insufficient to establish that a historical flag applies to current writing. Both stable identity and analyzed content (analyzedSentenceHash vs the current sentence's hash) must match for automatic attachment. When either cannot be verified, the flag remains historical context available to Pau for independent judgment. Pau may independently determine whether the original concern still applies.
18. **Note ids (v5):** Notes use stable ids when reliable and `null` otherwise; no temporary ids are invented. Notes without reliable ids remain readable, but cannot be targeted by operations requiring persistent identity (the same rule as sentences with `null` ids).
19. **Section metadata (v5):** Section `title`, `role`, and `status` are nullable (`string | null`). An explicitly stored blank heading (`""`) stays `""` and is kept distinct from a missing heading (`null`).
20. **Conversation turn ids (v6):** Conversation turn `id` is nullable (`string | null`). Readable turns without reliable ids stay readable without fabricating temporary ids, and operations requiring reliable persistent identity must not target them.
21. **Assignment component availability and limitations (v6):** `SnapshotAssignment` carries per-component statuses (`components`) and explicit `limitations` naming unavailable or partially recovered components and their failure reasons (`query_failed` or `malformed`, plus optional `excludedCount`). When reliable assignment information exists alongside retrieval failures or malformed data, overall `assignment.status` is `partial` while every readable component is preserved.
22. **Required sources notes (v6):** `requiredSources` includes optional `notes?: string` to preserve authentic stored instructions without inventing missing numeric counts, types, or scholarly flags (including requirements that contain only `notes`).
23. **Legacy block scope and inapplicability (v6):** `SnapshotLegacy` carries its own availability status (`SnapshotLegacyStatus`) and nullable `hasLoopSession` and `legacyDraftSectionIds`. Legacy academic metadata is restricted to verified fallback papers. Skeleton papers (and papers with Skeleton revision history) report `legacy.status: "not_applicable"` with `null` legacy fields and never receive legacy draft or loop-session data through this block. Valid Skeleton papers skip legacy database reads where practical. Verification diagnostics needed for safe legacy checks are preserved separately from the academic snapshot.
24. **Partial data recovery (v6):** For conversation turns, assignment files, and course readings, valid entries are preserved in their original sequence when neighboring entries are malformed. Incomplete retrieval is reported explicitly via `partial` status and limitation records including excluded malformed entry counts when reliably measurable. Entirely unreadable records (or collections where every entry is malformed and zero valid entries are recovered) remain `unavailable` and are never classified as confirmed `empty`. For `assignment_files`, the row-type column (`kind`) distinguishes non-file intake rows (`paste` or `link`), which are skipped with no limitation, from file uploads (`file`); a `file` row with a valid `filename` and a missing or blank `mime` is preserved with `mime: null` without inferring a MIME type from the filename extension, while a `file` row with a missing or blank `filename`, or a row with a missing or unrecognized `kind`, is treated as a malformed entry.

## Clarifications

**(a) Fingerprint:** The academic-input fingerprint covers assessment-relevant inputs only: the paper title (Skeleton title only), each section's heading (title) and student sentences, the assignment requirements, the rubric, and the sources actually used or cited in the paper. A change to the paper title or a section heading changes the fingerprint and so can change validity. Conversation, brainstorming notes, and unused research materials stay excluded.

Recipe (reusing the section-text-hash approach in `lib/papers/section-text-hash.ts` — SHA-256 of NFKC-normalized text, first 16 hex characters):
1. For each section in Skeleton order, build a section entry from the section heading (title) and the section's student sentences joined in order with a single space; hash that entry.
2. Combine, in this order: the paper title (Skeleton title only), the list of `sectionId:sectionHash` entries, the assignment requirements, the rubric, and the sources actually used or cited (each part JSON-encoded with stable key order).
3. Hash the combined string with the section-text-hash approach (SHA-256 of NFKC-normalized text, first 16 hex characters).

Completeness and validity: `contentHash` is `null` when any assessment-relevant input cannot be reliably established (the assignment requirements, the rubric, the paper content, or the relevant source information). Confirmed absence of an input (for example, the assignment has no rubric) is distinct from failed retrieval: confirmed absence is hashed as an explicit empty value, whereas failed retrieval makes `contentHash` `null`. Assessment `validity` is `unknown` whenever `evaluatedFingerprint` is `null`, the current `source.contentHash` is `null`, or the assessment's `status` is not `ok`. Two `null` fingerprints never establish validity (never `current`).

**(b) Verified legacy:** A paper is verified legacy only if it has legacy content rows **and** provably never had a Skeleton row. A genuinely unstarted paper with neither is `not_started` (with `source.kind` set to `not_started`). If the history cannot be established, the paper is treated as `unavailable`; unknown history never authorizes restoring historical content. Source metadata (`docVersion`, `updatedAt`, `updatedBy`) is `null` when unknown and never fabricated (for example, a legacy fallback paper has no Skeleton version, so `docVersion` is `null`, not `0`).

**(c) Authorship vs recording:** The student authors all writing in the paper (`authoredBy: "student"`). That is kept separate from which app component recorded or saved the sentence (`recordedVia`). Full provenance is deferred.

## Load status meanings

| Status | Meaning |
| --- | --- |
| `ok` | Loaded with content (and, for partial-capable components, no malformed entries excluded or component failures). |
| `partial` | Scoped to assignment, assignment components, conversation, and transitional legacy metadata: reliable data exists alongside retrieval failures or excluded malformed entries. Never presented as complete (`ok`) or confirmed `empty`. |
| `empty` | Loaded, and the student has no content there yet (for example, sections exist but are blank, or an empty conversation with zero malformed entries excluded). |
| `not_started` | Loaded, and nothing exists yet (for example, a genuinely unstarted paper with no Skeleton and no legacy content, a new conversation, or an assessment that has never run). |
| `not_applicable` | Scoped to `legacy.status`: paper has a Skeleton (or Skeleton revision history), so legacy academic metadata does not apply and is never mixed into the snapshot. |
| `unavailable` | Could not be read, history cannot be established, or all entries were malformed with zero valid entries recovered. Never presented as `empty` or `not_started` (for example, an inaccessible conversation must never be mistaken for a new one), and never replaced by legacy content. |

## Assessment state table

### Flow Check (`flow`)

| Case | `status` | `ran` | `flags` / `totals` | `evaluatedFingerprint` | `validity` |
| --- | --- | --- | --- | --- | --- |
| Completed, zero flags | `ok` | `true` | `flags: []`, `totals.flags: 0` (confirmed) | non-null or `null` | `current` / `outdated` / `unknown` |
| Completed, with flags | `ok` | `true` | `totals.flags > 0` | non-null or `null` | `current` / `outdated` / `unknown` |
| Never ran | `not_started` | `false` | `flags: []`, `totals: null` | `null` | `unknown` |
| History cannot be established | `unavailable` | `null` | `flags: []`, `totals: null` | `null` | `unknown` |
| Known assessment, details unavailable | `unavailable` | `true` | `flags: []`, `totals: null` | `null` | `unknown` |
| Historical assessment, validity unestablishable | `ok` | `true` | readable `flags` / `totals` | `null` | `unknown` |
| Outdated | `ok` | `true` | readable `flags` / `totals` | differs from `source.contentHash` | `outdated` |
| Current | `ok` | `true` | readable `flags` / `totals` | matches `source.contentHash` | `current` |

### Grade (`grade`)

Grade has no flags; "completed with zero flags / with flags" applies to Flow Check only. For grade, the equivalent of completion is `latest` not `null`.

| Case | `status` | `hasGrade` | `latest` | `historyCount` | `latest.evaluatedFingerprint` | `latest.validity` |
| --- | --- | --- | --- | --- | --- | --- |
| Completed grade | `ok` | `true` | not `null` | `>= 1` | non-null or `null` | `current` / `outdated` / `unknown` |
| Never graded | `not_started` | `false` | `null` | `0` (confirmed) | — | — |
| History cannot be established | `unavailable` | `null` | `null` | `null` | — | — |
| Known grade, details unavailable | `unavailable` | `true` | `null` | `>= 1` (or `null` if count cannot be established) | — | — |
| Historical grade, validity unestablishable | `ok` | `true` | not `null` | `>= 1` | `null` | `unknown` |
| Outdated | `ok` | `true` | not `null` | `>= 1` | differs from `source.contentHash` | `outdated` |
| Current | `ok` | `true` | not `null` | `>= 1` | matches `source.contentHash` | `current` |

### Consistency rules

- Assessment validity describes whether the academic inputs match those evaluated. It does not guarantee that every detail of the assessment is available or complete.
- `validity` is `unknown` whenever `status` is not `ok`, whenever `evaluatedFingerprint` is `null`, or whenever `source.contentHash` is `null`. Two `null` fingerprints never establish validity (never `current`).
- `flow.totals` is `null` unless Flow Check completed and its details are readable. Any member count inside `flow.totals` that cannot be established is `null`.
- An empty `flags` list with `status: "unavailable"` is not a confirmed zero-flag result.
- `flow.ran: true` with `status: "unavailable"` represents a known assessment whose details are unavailable.
- `grade.hasGrade` records whether a grade exists: `true` = at least one grade confirmed, `false` = confirmed never graded, `null` = existence cannot be established. Known grade existence stays readable whether or not `historyCount` or the latest details are readable.
- Unavailable counts and collections (`grade.historyCount`, `counts.sentences`, `counts.openNotes`, `counts.emptySectionIds`, `flow.totals` and its members) are `null` and never fabricated as `0` or `[]`; `0` or `[]` means confirmed absence.

## Transitional and deferred

- `legacy` block and `legacy_fallback` value of `source.kind` (transitional; removed after verified migration of legacy papers)
- Retiring the legacy overlay and legacy mirror (starting with Flow Check fix writing the Skeleton directly)
- AI Check claim creating a Skeleton
- Controlled, verified migration of legacy papers to Skeletons
- Assigning stable ids to older sentences that lack them (via a controlled migration)
- Thesis capability
- Full provenance
- Reliable conversation channel recording and differentiation (Phase 3)
- Acceptance criterion for the upcoming snapshot reader work: reliably identify the sources actually used or cited, so the fingerprint can be established and validity isn't permanently `unknown`.

## Guardrails

- Simultaneous-edit protections, duplicate-operation safeguards, revisions, and `patchSharedDocument` stay as they are.
- Future database migrations need the owner's approval.
- This contract adds no locks, confirmation buttons, or student-facing stages.
