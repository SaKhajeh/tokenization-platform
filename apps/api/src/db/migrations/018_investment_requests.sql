-- Investment requests (doc 09 D7): the company introduces a project for investment; the fund decides one of four:
-- more documents, credit scoring (opens the credit case), crowdfunding (opens the tokenised application), or reject.
-- The rest of the investment assessment happens outside the system.
create sequence investment_request_no_seq;

create table investment_requests (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  request_no    text not null unique,
  title         text not null,
  summary       text not null,
  stage         text not null check (stage in ('idea','prototype','pilot','sales','growth')),
  amount_rials  bigint not null check (amount_rials > 0),
  status        text not null default 'submitted' check (status in ('submitted','more_docs','scoring','crowdfunding','rejected','withdrawn')),
  company_note  text,
  decision_note text,
  decided_by    uuid references users(id),
  decided_at    timestamptz,
  created_by    uuid not null references users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- one open investment request per company
create unique index investment_requests_one_open on investment_requests (org_id) where status in ('submitted','more_docs','scoring');
create index investment_requests_status on investment_requests (status, created_at);

create table investment_request_events (
  id          uuid primary key,
  request_id  uuid not null references investment_requests(id),
  from_status text,
  to_status   text not null,
  note        text,
  actor_id    uuid references users(id),
  at          timestamptz not null default now()
);
