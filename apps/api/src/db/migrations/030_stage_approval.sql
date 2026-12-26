-- Doc 10 C14: after the expert confirms a payment stage, the credit manager (or the fund manager) approves it — never the
-- person who confirmed it — before finance prepares the payment.
alter table service_requests drop constraint if exists service_requests_status_check;
alter table service_requests add constraint service_requests_status_check check (status in (
  'letter','limit','limit_short','worksheet','cancelled','submitted','screening','returned','limitcheck','visit','predefense',
  'committee','innov','commitments','contract','completed','rejected',
  'debt_scoring','debt_rate','cheques','cheque_review',
  'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','stages','stage_review','stage_approval','deposit','issue','fw_check'));
drop index if exists service_requests_one_active;
create unique index service_requests_one_active on service_requests (org_id, service)
  where status not in ('contract','completed','rejected','cancelled',
    'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','stages','stage_review','stage_approval','deposit','issue');

alter table payment_stages drop constraint if exists payment_stages_status_check;
alter table payment_stages add constraint payment_stages_status_check check (status in ('submitted','returned','confirmed','approved','paid','closed'));
drop index if exists payment_stages_one_open;
create unique index payment_stages_one_open on payment_stages (request_id) where status in ('submitted','returned','confirmed','approved');
alter table payment_stages add column approved_by uuid references users(id);
alter table payment_stages add column approved_at timestamptz;
alter table payment_stages add column manager_note text;            -- why the manager sent it back to the expert
alter table payment_stages add constraint payment_stages_two_people check (approved_by is null or approved_by <> reviewed_by);
