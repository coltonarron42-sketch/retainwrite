# PaperSnapshot principles

This document records the owner's decisions for the `PaperSnapshot` type contract in `lib/papers/paper-snapshot.ts`. Nothing in the app reads from `PaperSnapshot` yet; it is only a shared shape for upcoming work. The North Star (`docs/north-star.md`) remains the highest authority for every decision.

## Decisions

1. **Export:** All contract types are exported so features can use them.
2. **Load status:** Empty, not started, and unavailable are kept distinct for paper content, assignment, Flow Check, and grade. Pau is given facts about what is missing, not scripts for what to say.
3. **Sentence ids:** Sentences use stable ids, and no temporary ids are invented. Sentences without ids stay readable, but sentence-specific actions do not target them; ids are added later only through a controlled migration.
4. **Fingerprint:** The fingerprint design is delegated to engineering and documented in the contract comments.
5. **Assessments:** Flow Check and grade results are tied to the academic inputs they actually evaluated. Validity is `current`, `outdated`, or `unknown`, and historical results without a fingerprint are `unknown`.
6. **Thesis:** There is no canonical thesis rule, and the derived thesis field is removed. Pau reads the student's argument from the paper itself and uses her judgment; there is no thesis lock or confirmation.
7. **Channel:** Conversation turns record the channel (`typed`, `voice`, `dictation`, or `unknown`). It is still one continuous conversation.
8. **Note tone:** Older notes without a stored tone stay unspecified rather than having a tone invented for them.
9. **Revisions:** Earlier Skeleton versions stay available through the existing revision service (`shared_document:revisions`) and are not part of the snapshot.
10. **Title:** The snapshot uses the Skeleton title only, with no fallback to `papers.title` except through a verified migration or recovery decided separately.
11. **Fallback:** The legacy fallback is used only for verified legacy papers.
12. **Unreadable Skeleton:** An unreadable Skeleton is reported as `unavailable` with no silent substitution of legacy content. Pau may provide feedback and coaching based on the information available to her. She must recognize the limitations of missing information and never present an assessment as complete or authoritative when required inputs are unavailable. Formal assessments require the information necessary for their intended scope. Missing information must not unnecessarily prevent useful coaching.
13. **Legacy and Skeleton:** Legacy data never supplements a paper that has a Skeleton. Content the student deleted stays deleted.
14. **Overlay and mirror:** The legacy overlay and legacy mirror are retired through a dependency-aware migration that starts with Flow Check fix writing to the Skeleton directly. A failed save is never shown as success.
15. **AI Check claim:** An AI Check claim will eventually create a Skeleton.
16. **Legacy migration:** Legacy papers are migrated to Skeletons through a controlled, verified migration, never as a side effect of a read.
17. **Flags:** Flags are tied to a stable sentence identity plus the content they analyzed. A flag without a reliable id never attaches to current writing; Pau judges whether the concern still applies. A matching sentence ID alone is insufficient to establish that a historical flag applies to current writing. Both stable identity and analyzed content (analyzedSentenceHash vs the current sentence's hash) must match for automatic attachment. When either cannot be verified, the flag remains historical context available to Pau for independent judgment.

## Clarifications

**(a) Fingerprint:** The academic-input fingerprint covers assessment-relevant inputs only: the student's paper text, assignment requirements, rubric, and sources actually used or cited in the paper. Conversation, brainstorming notes, and unused research materials do not change it.

Recipe (reusing the section-text-hash approach in `lib/papers/section-text-hash.ts` — SHA-256 of NFKC-normalized text, first 16 hex characters):
1. For each section in Skeleton order, hash the section's student sentences joined in order with a single space.
2. Combine, in this order: the list of `sectionId:sectionHash` pairs, the assignment requirements, the rubric, and the sources actually used or cited (each part JSON-encoded with stable key order).
3. Hash the combined string the same way (SHA-256 of NFKC-normalized text, first 16 hex characters). When content is unavailable, the fingerprint is `null`.

**(b) Verified legacy:** A paper is verified legacy only if it has legacy content rows **and** provably never had a Skeleton row. A paper with neither is `not_started`. If the history cannot be established, the paper is treated as `unavailable`; unknown history never authorizes restoring historical content.

**(c) Authorship vs recording:** The student authors all writing in the paper (`authoredBy: "student"`). That is kept separate from which app component recorded or saved the sentence (`recordedVia`). Full provenance is deferred.

## Load status meanings

| Status | Meaning |
| --- | --- |
| `ok` | Loaded with content. |
| `empty` | Loaded, and the student has no content there yet (for example, sections exist but are blank). |
| `not_started` | Loaded, and nothing exists yet (no Skeleton and no legacy content). |
| `unavailable` | Could not be read, or history cannot be established. Never presented as empty and never replaced by legacy content. |

## Transitional and deferred

- `legacy` block and `legacy_fallback` source kind (transitional; removed after verified migration of legacy papers)
- Retiring the legacy overlay and legacy mirror (starting with Flow Check fix writing the Skeleton directly)
- AI Check claim creating a Skeleton
- Controlled, verified migration of legacy papers to Skeletons
- Assigning stable ids to older sentences that lack them (via a controlled migration)
- Thesis capability
- Full provenance

## Guardrails

- Simultaneous-edit protections, duplicate-operation safeguards, revisions, and `patchSharedDocument` stay as they are.
- Future database migrations need the owner's approval.
- This contract adds no locks, confirmation buttons, or student-facing stages.
