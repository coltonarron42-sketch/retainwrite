"use client";

import type { ReactNode } from "react";
import { ATTENTION_TAG as NEEDS_ATTENTION } from "@/lib/chat/loop-steps";
import {
  compareIdeasDisplay,
  LABEL_EDIT,
  viewIdeasLabel,
  type LivingSectionModel,
  type SkeletonIdeaItem,
} from "@/lib/skeleton/living-model";
import type { LivingSkeletonNav } from "@/lib/skeleton/living-nav";
import {
  SkeletonHandEditPane,
  type SkeletonUndoSnapshot,
} from "@/components/skeleton/skeleton-hand-edit";

export const MARGIN_DONE = "#5FAF62";
export const MARGIN_REST = "#2A4430";
export const MARGIN_IDEAS_TICK = "#7E9482";

export function CheckBadge() {
  return (
    <span
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E7F3F3] text-[#0E6B6B]"
      aria-hidden="true"
      data-skeleton-check
    >
      <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
        <path
          d="m5 10.5 3 3 7-7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function AttentionLabel({ label = NEEDS_ATTENTION }: { label?: string }) {
  return (
    <span
      className="mt-1.5 inline-flex items-center gap-1.5 font-sans text-[14px] font-medium text-[#FEC100]"
      data-skeleton-attention
    >
      <svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true">
        <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6 3.4v2.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="6" cy="8.5" r="0.7" fill="currentColor" />
      </svg>
      {label}
    </span>
  );
}

export function IdeaBlock({
  ideas,
  className = "",
}: {
  ideas: readonly SkeletonIdeaItem[];
  className?: string;
}) {
  if (!ideas.length) return null;
  return (
    <div
      className={`rounded-[6px] bg-[#162B1A] px-4 py-3 text-left font-sans text-[15px] leading-[1.55] text-[#A7BBAA] ${className}`}
      data-skeleton-idea-block
    >
      <ul className="space-y-1.5">
        {ideas.map((idea) => (
          <li key={idea.id} className="flex items-start gap-2" data-skeleton-idea-item={idea.id}>
            <span aria-hidden="true" className="select-none text-[#7E9482]">
              -
            </span>
            <span>{idea.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function bottomRailColor(model: LivingSectionModel): string {
  return model.progress === "drafted" ? MARGIN_DONE : MARGIN_REST;
}

function tickColorFor(model: LivingSectionModel): string {
  if (model.progress === "drafted" || model.progress === "partial") return MARGIN_DONE;
  if (model.progress === "ideas_only") return MARGIN_IDEAS_TICK;
  return MARGIN_REST;
}

/**
 * Renders the 3px vertical margin rule and 12x3px tick for one section row.
 * Starts at the first tick and ends at the last tick without extending past either.
 */
export function MarginRuleRail({
  model,
  prevModel,
}: {
  model: LivingSectionModel;
  prevModel: LivingSectionModel | null;
}) {
  const isFirst = model.pos === 0;
  const isLast = model.pos === model.total - 1;
  const tickColor = tickColorFor(model);
  const topColor = prevModel ? bottomRailColor(prevModel) : tickColor;
  const lowerStyle =
    model.progress === "partial"
      ? {
          background: `linear-gradient(to bottom, ${MARGIN_DONE} 0%, ${MARGIN_DONE} ${Math.round(model.draftedShare * 100)}%, ${MARGIN_REST} ${Math.round(model.draftedShare * 100)}%, ${MARGIN_REST} 100%)`,
        }
      : {
          backgroundColor: model.progress === "drafted" ? MARGIN_DONE : MARGIN_REST,
        };

  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-[16px]" data-margin-rule={model.progress}>
      {!isFirst ? (
        <span
          className="absolute left-0 top-0 w-[3px]"
          style={{ height: isLast ? "29px" : "26px", backgroundColor: topColor }}
        />
      ) : null}
      <span
        className="absolute left-0 top-[26px] h-[3px] w-[12px]"
        style={{ backgroundColor: tickColor }}
      />
      {!isLast ? (
        <span
          className="absolute bottom-0 left-0 top-[26px] w-[3px]"
          style={lowerStyle}
        />
      ) : null}
    </span>
  );
}

export function LivingSectionBody({
  paperId,
  model,
  nav,
  canEdit,
  onSelectSentence,
  onViewIdeas,
  onEditSentence,
  onAddAt,
  onBackFromEdit,
  onSaved,
  onEditWithPau,
}: {
  paperId?: string;
  model: LivingSectionModel;
  nav: LivingSkeletonNav;
  canEdit: boolean;
  onSelectSentence: (sentencePos: number) => void;
  onViewIdeas: () => void;
  onEditSentence: () => void;
  onAddAt: (insertAt: number) => void;
  onBackFromEdit: () => void;
  onSaved?: (snapshot: SkeletonUndoSnapshot, nextProse: string) => void;
  onEditWithPau?: (payload: {
    sectionKey: string;
    sectionTitle: string;
    sectionProse: string;
    sentencePos: number;
    sentenceText: string;
    composerSeed: string;
  }) => void;
}) {
  if (nav.screen === "edit" && nav.sectionId === model.section.id && paperId && onSaved) {
    const handMode =
      nav.editTarget.type === "edit"
        ? ({ kind: "edit", sentenceIndex: nav.editTarget.sentencePos } as const)
        : ({ kind: "add", insertAt: nav.editTarget.insertAt } as const);
    return (
      <SkeletonHandEditPane
        paperId={paperId}
        sectionTitle={model.section.title}
        sectionKey={model.sectionKey}
        prose={model.prose}
        mode={handMode}
        variant="living"
        onBack={onBackFromEdit}
        onSaved={onSaved}
        onEditWithPau={
          onEditWithPau
            ? ({ sentenceIndex: pos, sentenceText, composerSeed }) =>
                onEditWithPau({
                  sectionKey: model.sectionKey,
                  sectionTitle: model.section.title,
                  sectionProse: model.prose,
                  sentencePos: pos,
                  sentenceText,
                  composerSeed,
                })
            : undefined
        }
      />
    );
  }

  if (nav.screen === "compare" && nav.sectionId === model.section.id) {
    const chosen = model.sentences[nav.sentencePos] ?? model.sentences[0] ?? null;
    if (!chosen) return null;
    const compare = compareIdeasDisplay(chosen.linkedIdeas);
    return (
      <div className="mt-3 overflow-hidden rounded-[6px]" data-skeleton-compare>
        <div
          className="bg-[#162B1A] px-4 py-4 text-left"
          data-skeleton-compare-ideas={compare.hasIdeas ? "linked" : "empty"}
        >
          {compare.hasIdeas ? (
            <div className="space-y-2.5 border-l-[3px] border-[#FEC100] pl-3" data-skeleton-compare-bar>
              {compare.ideas.map((idea) => (
                <p
                  key={idea.id}
                  className="font-sans text-[16px] leading-[1.55] text-[#B5C9B8]"
                  data-skeleton-compare-idea={idea.id}
                >
                  {idea.text}
                </p>
              ))}
            </div>
          ) : (
            <p
              className="font-sans text-[15px] not-italic leading-[1.55] text-[#A7BBAA]"
              data-skeleton-no-ideas
            >
              {compare.emptyLabel}
            </p>
          )}
        </div>
        <div className="rounded-b-[4px] bg-[#F5F5F1]">
          <div
            className="border-l-[3px] border-[#FEC100] bg-white px-5 py-4 text-left font-display text-[16.5px] leading-[1.6] text-[#151915]"
            data-skeleton-compare-sentence
          >
            {chosen.text}
          </div>
          {canEdit ? (
            <div className="flex items-center px-5">
              <button
                type="button"
                className="skel-plain-action skel-focus-light"
                data-skeleton-edit-sentence
                onClick={onEditSentence}
              >
                {LABEL_EDIT}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const selectedPos =
    nav.screen === "selected" && nav.sectionId === model.section.id ? nav.sentencePos : null;

  return (
    <div className="mt-3 text-left" data-skeleton-expanded={model.section.id}>
      {model.sentences.length > 0 ? (
        <div className="overflow-hidden rounded-[4px] bg-[#F5F5F1]" data-skeleton-paper>
          {model.sentences.map((sentence) => {
            const isSelected = selectedPos === sentence.pos;
            const isDimmed = selectedPos !== null && !isSelected;
            return (
              <div
                key={sentence.id}
                className={sentence.pos > 0 ? "border-t border-[#E4E6DE]" : ""}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  data-skeleton-sentence={sentence.pos}
                  data-selected={isSelected ? "" : undefined}
                  onClick={() => onSelectSentence(sentence.pos)}
                  className={`skel-focus-light block w-full cursor-pointer px-5 py-4 text-left font-display text-[16.5px] leading-[1.6] ${
                    isSelected
                      ? "border-l-[3px] border-[#FEC100] bg-white text-[#151915]"
                      : isDimmed
                        ? "bg-[#F5F5F1] text-[#566056]"
                        : "bg-[#F5F5F1] text-[#151915] hover:bg-white/60"
                  }`}
                >
                  {sentence.text}
                </button>
                {isSelected ? (
                  <div
                    className="flex items-center gap-6 bg-[#F5F5F1] px-5"
                    data-skeleton-sentence-actions
                  >
                    <button
                      type="button"
                      className="skel-plain-action skel-focus-light"
                      data-skeleton-view-ideas
                      onClick={onViewIdeas}
                    >
                      {viewIdeasLabel(sentence.linkedIdeas.length)}
                    </button>
                    {canEdit ? (
                      <button
                        type="button"
                        className="skel-plain-action skel-focus-light"
                        data-skeleton-edit-sentence
                        onClick={onEditSentence}
                      >
                        {LABEL_EDIT}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          {canEdit && selectedPos === null ? (
            <div className="border-t border-[#E4E6DE] px-5">
              <button
                type="button"
                className="skel-plain-action skel-focus-light text-[15px]"
                data-skeleton-add-sentence={model.sentences.length}
                onClick={() => onAddAt(model.sentences.length)}
              >
                + Add
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {model.remainingIdeas.length > 0 ? (
        <IdeaBlock
          ideas={model.remainingIdeas}
          className={model.sentences.length > 0 ? "mt-3" : ""}
        />
      ) : null}
      {canEdit && model.sentences.length === 0 ? (
        <div className="mt-2">
          <button
            type="button"
            className="skel-focus inline-flex min-h-[48px] items-center bg-transparent px-0 font-sans text-[15px] font-semibold text-[#B5C9B8] hover:text-white"
            data-skeleton-add-sentence={0}
            onClick={() => onAddAt(0)}
          >
            + Add
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DesktopSectionPane({
  model,
  children,
}: {
  model: LivingSectionModel;
  children: ReactNode;
}) {
  return (
    <section
      className="mx-auto w-full max-w-[680px] text-left"
      aria-label={model.section.title}
      data-skeleton-desktop-pane={model.section.id}
    >
      <p className="flex items-center gap-2.5 font-sans text-[13px] font-medium text-[#B5C9B8]" data-skeleton-eyebrow>
        <span aria-hidden="true" className="inline-block h-[2px] w-4 bg-[#FEC100]" />
        Section {model.pos + 1} of {model.total}
      </p>
      <h3
        className="mt-2 font-display text-[26px] font-semibold leading-[1.25] text-white"
        data-skeleton-pane-title
      >
        {model.section.title}
      </h3>
      <div className="mt-5">{children}</div>
    </section>
  );
}
