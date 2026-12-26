-- Doc 10 C14: a facility's payments after the first one. The contracts make each payment depend on the company's written
-- request, the right spending of the earlier stages, progress confirmed by the fund, and enough collateral.
alter table service_requests drop constraint if exists service_requests_status_check;
alter table service_requests add constraint service_requests_status_check check (status in (
  'letter','limit','limit_short','worksheet','cancelled','submitted','screening','returned','limitcheck','visit','predefense',
  'committee','innov','commitments','contract','completed','rejected',
  'debt_scoring','debt_rate','cheques','cheque_review',
  'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','stages','stage_review','deposit','issue','fw_check'));
drop index if exists service_requests_one_active;
create unique index service_requests_one_active on service_requests (org_id, service)
  where status not in ('contract','completed','rejected','cancelled',
    'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','stages','stage_review','deposit','issue');
alter table service_requests add column stages_closed jsonb;         -- { by, at, reason, unpaid } when the fund ends the remaining stages

create table payment_stages (
  id               uuid primary key,
  org_id           uuid not null references orgs(id),
  request_id       uuid not null references service_requests(id),
  seq              int not null check (seq >= 2),                    -- the first payment needs no request
  amount           bigint not null check (amount > 0),               -- asked by the company
  spent            bigint not null check (spent >= 0),               -- of what was paid before
  progress_pct     int not null check (progress_pct between 0 and 100),
  report           text not null,
  document_ids     uuid[] not null default '{}',
  status           text not null default 'submitted' check (status in ('submitted','returned','approved','paid','closed')),
  approved_amount  bigint check (approved_amount > 0),
  confirmed_pct    int check (confirmed_pct between 0 and 100),
  review_note      text,
  return_reason    text,
  requested_by     uuid not null references users(id),
  requested_at     timestamptz not null default now(),
  reviewed_by      uuid references users(id),
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  unique (request_id, seq)
);
create index payment_stages_org_idx on payment_stages (org_id);
create unique index payment_stages_one_open on payment_stages (request_id) where status in ('submitted','returned','approved');

alter table service_payouts add column stage_id uuid references payment_stages(id);
alter table service_payouts drop constraint if exists service_payouts_purpose_check;
alter table service_payouts add constraint service_payouts_purpose_check check (purpose in ('debt_price','facility_first','facility_stage'));

-- requests completed by their first payment before this change, with part of the approved amount still unpaid, open again
with paid as (select request_id, sum(amount) as s from service_payouts where status = 'completed' group by request_id),
reopened as (
  update service_requests r set status = 'stages', updated_at = now() from paid
  where paid.request_id = r.id and r.status = 'completed' and r.service not in ('debt','guarantee') and paid.s < r.approved_amount
  returning r.id)
insert into service_request_events (id, request_id, from_status, to_status, actor_id, note)
select gen_random_uuid(), id, 'completed', 'stages', null, 'migration 029: the remaining payment stages' from reopened;
