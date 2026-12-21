-- Doc 10 C1/C3: two new service families on the request letter — the fund's internal facilities and debt purchase.
-- (The contracts, signing, payout, debt and guarantee tables follow in 027.)
alter table service_requests drop constraint if exists service_requests_service_check;
alter table service_requests add constraint service_requests_service_check
  check (service in ('prototype','preindustrial','industrial','growth','contract','leasing','istisna','internal','debt','guarantee'));

-- the new steps: debt scoring and cheques, the contract tail, payment, guarantee deposit and issue (doc 10 §3)
alter table service_requests drop constraint if exists service_requests_status_check;
alter table service_requests add constraint service_requests_status_check check (status in (
  'letter','limit','limit_short','worksheet','cancelled','submitted','screening','returned','limitcheck','visit','predefense',
  'committee','innov','commitments','contract','completed','rejected',
  'debt_scoring','debt_rate','cheques','cheque_review',
  'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','deposit','issue','fw_check'));
-- one live request per service, until its contract stage (as before; the contract stage now has several steps) — @tp/domain NOT_LIVE
drop index if exists service_requests_one_active;
create unique index service_requests_one_active on service_requests (org_id, service)
  where status not in ('contract','completed','rejected','cancelled',
    'contract_draft','contract_review','signing','slots','slot_pick','in_person','activation','payout','deposit','issue');
