-- Crowdfunding offerings (doc 09 S14–S16): a series per approved crowdfunding application, its offering terms
-- (prepared by the tokenisation officer, published by the fund manager) and the companies' subscriptions, paid by
-- reserving wallet money (org_available → org_reserved[series]). Issuance, tokens and payouts: next round.
create sequence series_code_seq;

create table series (
  id              uuid primary key,
  series_code     text not null unique,
  application_id  uuid not null unique references applications(id),
  initiative_id   uuid not null references initiatives(id),
  applicant_org_id uuid not null references orgs(id),
  status          text not null default 'draft',
  title           text not null,
  summary         text not null,
  terms           jsonb not null,
  terms_hash      text,
  prepared_by     uuid not null references users(id),
  submitted_by    uuid references users(id),
  submitted_at    timestamptz,
  published_by    uuid references users(id),
  published_at    timestamptz,
  closed_at       timestamptz,
  close_result    jsonb,
  cancel_reason   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (published_by is null or published_by <> prepared_by)
);
create index series_status_idx on series (status, created_at);

create table series_events (
  id          uuid primary key,
  series_id   uuid not null references series(id),
  from_status text,
  to_status   text not null,
  actor_id    uuid references users(id),
  note        text,
  at          timestamptz not null default now()
);

create table subscriptions (
  id               uuid primary key,
  series_id        uuid not null references series(id),
  org_id           uuid not null references orgs(id),
  units            bigint not null check (units > 0),
  amount           bigint not null check (amount > 0),
  status           text not null check (status in ('pending_approval','reserved','allocated','released','cancelled')),
  terms_hash       text not null,             -- the terms the company accepted (with the risk statement)
  prepared_by      uuid not null references users(id),
  approved_by      uuid references users(id),
  single_user      boolean not null default false,
  reserved_at      timestamptz,               -- first come, first served
  journal_entry_id uuid references journal_entries(id),
  release_entry_id uuid references journal_entries(id),
  closed_reason    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (approved_by is null or approved_by <> prepared_by or single_user)
);
create index subscriptions_series_idx on subscriptions (series_id, reserved_at);
create index subscriptions_org_idx on subscriptions (org_id, created_at);
-- one live subscription per company per offering (to change it, cancel and subscribe again)
create unique index subscriptions_one_live on subscriptions (series_id, org_id) where status in ('pending_approval','reserved');
