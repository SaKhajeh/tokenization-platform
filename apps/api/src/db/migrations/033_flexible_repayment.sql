-- Doc 10 C18: the committee's own instalments (dates and amounts) instead of equal ones.
alter table contracts add column plan jsonb;                          -- [{ month | due, amount }], amounts in rials

-- Doc 10 C19: a repayment that did not come through the wallet or a cheque in the register. One person records it with a
-- document, another confirms it; only then does the debt go down. It is not in the wallet ledger: no wallet money moved.
create table outside_payments (
  id          uuid primary key,
  org_id      uuid not null references orgs(id),
  request_id  uuid not null references service_requests(id),
  amount      bigint not null check (amount > 0),
  paid_on     date not null,
  way         text not null check (way in ('facility','transfer','cash','other')),
  reference   text,                                                   -- tracking number, receipt, or the new facility's number
  reason      text not null,
  document_id uuid not null references documents(id),
  status      text not null default 'recorded' check (status in ('recorded','confirmed','rejected','cancelled')),
  recorded_by uuid not null references users(id),
  recorded_at timestamptz not null default now(),
  decided_by  uuid references users(id),
  decided_at  timestamptz,
  note        text,
  check (decided_by is null or decided_by <> recorded_by)
);
create index outside_payments_request_idx on outside_payments (request_id);
create index outside_payments_org_idx on outside_payments (org_id);

-- Doc 10 C20: a payout that first settles (part of) another facility of the company; only the rest goes to the bank.
alter table service_payouts add column settle_request_id uuid references service_requests(id);
alter table service_payouts add column settle_amount bigint;
alter table service_payouts alter column bank_account_id drop not null;
alter table service_payouts alter column iban drop not null;
alter table service_payouts add constraint service_payouts_settle_check check (
  (settle_amount is null) = (settle_request_id is null) and (settle_amount is null or (settle_amount > 0 and settle_amount <= amount and settle_request_id <> request_id)));
alter table service_payouts add constraint service_payouts_bank_check check (
  (iban is null) = (bank_account_id is null) and (iban is not null or settle_amount = amount));
create index service_payouts_settle_idx on service_payouts (settle_request_id) where settle_request_id is not null;

alter table facility_repayments drop constraint facility_repayments_method_check;
alter table facility_repayments add constraint facility_repayments_method_check check (method in ('wallet','cheque','outside','facility'));
alter table facility_repayments add column outside_id uuid unique references outside_payments(id);
alter table facility_repayments add column payout_id uuid unique references service_payouts(id);
alter table facility_repayments add constraint facility_repayments_outside_check check ((method = 'outside') = (outside_id is not null));
alter table facility_repayments add constraint facility_repayments_facility_check check ((method = 'facility') = (payout_id is not null));
