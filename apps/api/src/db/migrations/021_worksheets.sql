-- Worksheets and the review after them (doc 09 S21–S24, phase 3).
alter table service_requests drop constraint if exists service_requests_status_check;
alter table service_requests add constraint service_requests_status_check check (status in (
  'letter','limit','limit_short','worksheet','cancelled','submitted','screening','returned','limitcheck','visit','predefense',
  'committee','innov','commitments','contract','completed','rejected'));
-- one live request per service: everything until the contract stage (followed in person) or an end
drop index if exists service_requests_one_active;
create unique index service_requests_one_active on service_requests (org_id, service)
  where status not in ('contract','completed','rejected','cancelled');

alter table service_requests
  add column worksheet        jsonb not null default '{}',
  add column worksheet_amount bigint,
  add column submitted_by     uuid references users(id),
  add column submitted_at     timestamptz,
  add column returned_at      timestamptz,
  add column issues           jsonb not null default '[]',   -- [{key, msg, done}] from the fund's screening or pre-defense
  add column review           jsonb not null default '{}',   -- what each stage recorded (screening, limit check, visit, …)
  add column approved_amount  bigint,
  add column buyer_org_id     uuid references orgs(id),
  add column buyer_invited_at timestamptz,
  add column commitments_signed_by uuid references users(id),
  add column commitments_signed_at timestamptz,
  add column usage_id         uuid references limit_usages(id);

alter table limit_usages drop constraint if exists limit_usages_source_type_check;
alter table limit_usages add constraint limit_usages_source_type_check
  check (source_type in ('existing_guarantee','existing_facility','application','series','service_request'));


-- an invitation SMS to a leasing / istisna buyer who has no account yet goes through the SMS outbox without a notification
alter table sms_outbox alter column notification_id drop not null;
