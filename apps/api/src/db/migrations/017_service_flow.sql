-- The service flow (doc 09, approved 2026-12-07): Ghazal inquiry → opened facilities → request letter → credit limit →
-- worksheet. The guarantee needs no inquiry. The tokenised financing application (applications) is opened per company
-- by the fund after an investment review (crowdfunding).

-- registration facts used by the rules and the expert (sales in rials, from the last tax return or statement)
alter table orgs add column kb_status text check (kb_status in ('yes','no','in_progress'));
alter table orgs add column activity_field text;
alter table orgs add column province text;
alter table orgs add column sales_last_year bigint check (sales_last_year is null or sales_last_year >= 0);
alter table orgs add column contact_email text;
alter table orgs add column heard_from text;
alter table orgs add column crowdfunding_enabled boolean not null default false;
alter table orgs add column crowdfunding_enabled_by uuid references users(id);

-- eligibility by sales and caps per route (versioned; the credit expert edits)
create table service_rules (
  version    int primary key,
  rules      jsonb not null,
  note       text,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

-- the Ghazal inquiry: the company asks; the expert reads Ghazal by hand and opens routes with a ceiling each
create table service_inquiries (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  kind          text not null default 'first' check (kind in ('first','again')),
  status        text not null default 'submitted' check (status in ('submitted','done','declined')),
  request_text  text not null,
  interests     text[] not null default '{}',
  change_note   text,                                   -- a reassessment: what changed in Ghazal
  ghazal        jsonb,                                  -- {kb, kb_valid_to, products, stage, sales, remarks}
  ghazal_by     uuid references users(id),
  ghazal_at     timestamptz,
  opened        jsonb,                                  -- {route: {on, max_rials, note}}
  message       text,
  decided_by    uuid references users(id),
  decided_at    timestamptz,
  submitted_by  uuid not null references users(id),
  created_at    timestamptz not null default now()
);
create index service_inquiries_org on service_inquiries (org_id, created_at desc);
create unique index service_inquiries_one_open on service_inquiries (org_id) where status = 'submitted';

-- the request letter for one service, then its route through the limit to the worksheet
create sequence service_request_no_seq;
create table service_requests (
  id                 uuid primary key,
  org_id             uuid not null references orgs(id),
  request_no         text unique,
  service            text not null check (service in ('prototype','preindustrial','industrial','growth','contract','leasing','istisna','guarantee')),
  status             text not null default 'letter' check (status in ('letter','limit','limit_short','worksheet','cancelled')),
  subject            text not null default '',
  amount_rials       bigint check (amount_rials is null or amount_rials > 0),
  collateral_offered text[] not null default '{}',
  inquiry_id         uuid references service_inquiries(id),
  signed_by          uuid references users(id),
  signed_at          timestamptz,
  limit_capacity     bigint,                            -- what the limit allowed when last checked
  created_by         uuid not null references users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index service_requests_org on service_requests (org_id, created_at desc);
create unique index service_requests_one_active on service_requests (org_id, service) where status in ('letter','limit','limit_short');

create table service_request_events (
  id          uuid primary key,
  request_id  uuid not null references service_requests(id),
  from_status text,
  to_status   text not null,
  actor_id    uuid references users(id),
  note        text,
  at          timestamptz not null default now()
);
