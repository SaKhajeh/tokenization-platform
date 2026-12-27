-- Doc 10 C17: problem loans — calling the whole debt, new instalment dates, and forgiving the penalty. One person
-- proposes, another approves with OTP; new dates also need the company's acceptance. Nothing here changes the ledger.
create table loan_actions (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  request_id    uuid not null references facility_loans(request_id),
  kind          text not null check (kind in ('call','reschedule','waive')),
  payload       jsonb not null,            -- call: { ground, pay_by }; reschedule: { items: [{due, amount}] }; waive: { amount }
  reason        text not null,             -- the fund's own words; the company sees it for a call and an offer
  status        text not null default 'proposed' check (status in ('proposed','offered','done','rejected','declined','cancelled')),
  proposed_by   uuid not null references users(id),
  proposed_at   timestamptz not null default now(),
  decided_by    uuid references users(id),
  decided_at    timestamptz,
  decision_note text,
  answered_by   uuid references users(id), -- the company, for new dates
  answered_at   timestamptz,
  effective_on  date,                      -- the Tehran day it took effect; the loan is replayed with it
  effective_at  timestamptz,
  notice_on     date,                      -- a call: the day the written notice went to the company and the guarantors
  notice_by     uuid references users(id),
  created_at    timestamptz not null default now(),
  check (decided_by is null or decided_by <> proposed_by),
  check ((status = 'done') = (effective_on is not null and effective_at is not null))
);
create index loan_actions_request_idx on loan_actions (request_id);
create index loan_actions_org_idx on loan_actions (org_id);
create unique index loan_actions_one_open on loan_actions (request_id, kind) where status in ('proposed','offered');
