-- Durable sentence-level draft storage with source roadmap idea links.
-- Additive after 0017_ghost_shapes.sql. Do not apply from the app.
-- Run on project "Retain write" (hstxsytpcpusmjlcrhfz) only.
-- RLS scopes every row to the authenticated paper owner. Anon gets no privileges.

create table if not exists public.paper_draft_sentences (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  section_key text not null,
  sentence_id text not null,
  position integer not null,
  sentence_text text not null,
  source_idea_ids text[] not null default '{}'::text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (paper_id, section_key, sentence_id)
);

create index if not exists paper_draft_sentences_paper_section_pos_idx
  on public.paper_draft_sentences (paper_id, section_key, position);

create index if not exists paper_draft_sentences_user_paper_idx
  on public.paper_draft_sentences (user_id, paper_id);

alter table public.paper_draft_sentences enable row level security;

drop policy if exists paper_draft_sentences_own on public.paper_draft_sentences;
create policy paper_draft_sentences_own on public.paper_draft_sentences
  for all
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.papers p
      where p.id = paper_id and p.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.papers p
      where p.id = paper_id and p.user_id = auth.uid()
    )
  );

revoke all on table public.paper_draft_sentences from public;
revoke all on table public.paper_draft_sentences from anon;
grant select, insert, update, delete on table public.paper_draft_sentences to authenticated, service_role;
