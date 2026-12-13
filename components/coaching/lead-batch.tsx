"use client";

import { DsButton } from "@/components/ui/ds-button";
import { leadTierLabel } from "@/lib/coaching/exampleLeads";
import type { PreparedLead } from "@/lib/coaching/leadBatch";
import { leadSearchLinks, leadSearchQuery } from "@/lib/coaching/searchLinks";

const LEAD_GRADE_NOTE = "This is a lead to check, not a source you can cite yet.";
const OUTSIDE_THE_BOX = "Outside the box";
const PICK_ANYWAY = "Pick anyway";
const PICK_THIS_LEAD = "Pick this lead";
const SHOW_MORE_LEADS = "Show me 3–5 more";
const TO_VERIFY = "To verify";

type PersonalExample = { id?: string; text: string };

type Props = {
  ranked: PreparedLead[];
  wildcard: PreparedLead | null;
  capReached: boolean;
  searchPrompt: string | null;
  personalExample?: PersonalExample | null;
  searchTerms?: { term: string; why: string }[];
  onPick: (lead: PreparedLead) => void;
  onShowMore?: () => void;
  onOwnExample?: () => void;
  onNameSomeone?: () => void;
};

function badgeLabel(lead: PreparedLead): string {
  if (lead.status === "to_verify" || !("verifyBadge" in lead)) return TO_VERIFY;
  return TO_VERIFY;
}

function SearchLinks({ lead }: { lead: PreparedLead }) {
  const links = leadSearchLinks(leadSearchQuery({ name: lead.name, concept: lead.lessonLink || lead.whyFits }));
  const items = [
    { href: links.articles, label: "Articles" },
    { href: links.news, label: "News" },
    { href: links.videos, label: "Videos" },
  ];
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-ds-muted">
      <span>Search it:</span>
      {items.map((item) => (
        <a
          key={item.label}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-ds-ink underline decoration-2 decoration-ds-accent underline-offset-4"
        >
          {item.label}
        </a>
      ))}
    </p>
  );
}

export function LeadBatchView({
  ranked,
  wildcard,
  capReached,
  searchPrompt,
  personalExample,
  searchTerms,
  onPick,
  onShowMore,
  onOwnExample,
  onNameSomeone,
}: Props) {
  return (
    <div className="space-y-4" data-lead-batch>
      {searchTerms?.length ? (
        <div className="rounded-[10px] border border-ds-border bg-ds-surface p-4" data-search-terms>
          <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Search terms</p>
          <ul className="mt-2 space-y-2">
            {searchTerms.map((row) => (
              <li key={row.term}>
                <p className="font-medium text-ds-ink">{row.term}</p>
                <p className="text-[15px] text-ds-muted">{row.why}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {personalExample?.text ? (
        <div className="rounded-full border border-ds-border bg-ds-sage-wash px-4 py-2 text-[15px] text-ds-ink" data-your-example>
          <span className="mr-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">Your example</span>
          {personalExample.text}
        </div>
      ) : null}
      <ul className="space-y-3" aria-label="Directions to check" data-choice-row style={{ scrollMarginBottom: "calc(var(--rw-dock-h, 0px) + 16px)" }}>
        {ranked.map((lead) => (
          <li key={lead.name} className="rounded-[10px] border border-ds-border bg-ds-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium text-ds-ink">
                {lead.rank ? <span className="mr-2 text-[13px] text-ds-muted">#{lead.rank}</span> : null}
                {lead.name}
              </p>
              <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{badgeLabel(lead)}</span>
            </div>
            {lead.sourcePlace ? (
              <p className="mt-1 text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted" data-lead-tier={lead.sourcePlace}>
                {leadTierLabel(lead.sourcePlace)}
              </p>
            ) : null}
            <p className="mt-1 text-[15px] text-ds-muted">Fits your rubric: {lead.whyFits}</p>
            {lead.highlightMoves?.length ? (
              <p className="mt-1 text-[15px] text-ds-muted">
                General background, check before citing: {lead.highlightMoves.slice(0, 2).join(" ")}
              </p>
            ) : null}
            <SearchLinks lead={lead} />
            <DsButton type="button" size="sm" variant="secondary" className="mt-3" onClick={() => onPick(lead)}>
              {PICK_THIS_LEAD}
            </DsButton>
          </li>
        ))}
      </ul>
      {wildcard ? (
        <div className="rounded-[10px] border border-dashed border-ds-border bg-ds-page p-4" data-wildcard-lead data-choice-row style={{ scrollMarginBottom: "calc(var(--rw-dock-h, 0px) + 16px)" }}>
          <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{OUTSIDE_THE_BOX}</p>
          <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
            <p className="font-medium text-ds-ink">{wildcard.name}</p>
            <span className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ds-muted">{badgeLabel(wildcard)}</span>
          </div>
          <p className="mt-1 text-[15px] text-ds-muted">{wildcard.wildcardWhy ?? wildcard.whyOutsideBox}</p>
          {wildcard.gradeRiskNote ? <p className="mt-1 text-[15px] text-ds-muted">{wildcard.gradeRiskNote}</p> : <p className="mt-1 text-[15px] text-ds-muted">{LEAD_GRADE_NOTE}</p>}
          {wildcard.controversyNote ? <p className="mt-1 text-[15px] text-ds-muted">{wildcard.controversyNote}</p> : null}
          <SearchLinks lead={wildcard} />
          <DsButton type="button" size="sm" variant="secondary" className="mt-3" onClick={() => onPick(wildcard)}>
            {PICK_ANYWAY}
          </DsButton>
        </div>
      ) : null}
      {capReached && searchPrompt ? (
        <div className="rounded-[10px] bg-ds-surface p-4 text-[15px]">
          <p className="font-medium text-ds-ink">Search it yourself</p>
          <p className="mt-2 text-ds-muted">{searchPrompt}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {onShowMore && !capReached ? (
          <DsButton type="button" size="sm" variant="ghost" onClick={onShowMore}>
            {SHOW_MORE_LEADS}
          </DsButton>
        ) : null}
        {onNameSomeone ? (
          <DsButton type="button" size="sm" variant="ghost" onClick={onNameSomeone}>
            I have someone specific to look into
          </DsButton>
        ) : null}
        {onOwnExample ? (
          <DsButton type="button" size="sm" variant="ghost" onClick={onOwnExample}>
            I&apos;ll use my own example
          </DsButton>
        ) : null}
      </div>
    </div>
  );
}
