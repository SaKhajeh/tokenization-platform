-- Doc 10 C27: a request may end between the committee and the first payment. The company declines before it signs; the
-- fund proposes and another person approves.
create table request_endings (
  id          uuid primary key,
  org_id      uuid not null references orgs(id),
  request_id  uuid not null references service_requests(id),
  reason      text not null,
  status      text not null default 'proposed' check (status in ('proposed','approved','rejected','cancelled')),
  proposed_by uuid not null references users(id),
  proposed_at timestamptz not null default now(),
  decided_by  uuid references users(id),
  decided_at  timestamptz,
  note        text,
  check (decided_by is null or status = 'cancelled' or decided_by <> proposed_by)
);
create unique index request_endings_one_open on request_endings (request_id) where status = 'proposed';
alter table service_requests add column end_reason text;
alter table guarantees drop constraint guarantees_status_check;
alter table guarantees add constraint guarantees_status_check check (status in ('pending_payment','paid','issued','returned','cancelled'));

-- Doc 10 C28: after a cancelled offering the fund manager opens a new one or closes the application.
alter table series drop constraint series_application_id_key;
create unique index series_one_live_per_application on series (application_id) where status <> 'cancelled';

-- Doc 10 C26: crowdfunding brings money, so it is measured against the facilities ceiling.
alter table applications alter column service_type set default 'facility';
update applications set service_type = 'facility' where status in ('draft','submitted','screening','returned','resubmitted','awaiting_payment','credit_assessment');

-- Doc 09 D7: the tokenisation officer recommends crowdfunding, the fund manager decides.
alter table investment_requests add column recommend_note text;
alter table investment_requests add column recommended_by uuid references users(id);
alter table investment_requests add column recommended_at timestamptz;
