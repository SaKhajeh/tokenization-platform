-- Doc 10 C30–C31. What a facility holds of the credit limit falls as it is repaid (`amount_rials` stays what was approved),
-- and a new facility may be marked as settling an older one, so that the same debt is not counted twice.
alter table limit_usages add column repaid_rials bigint not null default 0 check (repaid_rials >= 0);
alter table service_requests
  add column settles_id     uuid references facility_loans(request_id),
  add column settles_amount bigint check (settles_amount > 0),  -- to be paid to the old debt before anything to the company
  add column settles_frees  bigint check (settles_frees >= 0),  -- what that still frees of the limit; falls as the payouts settle it
  add column settles_by     uuid references users(id),
  add column settles_at     timestamptz,
  add constraint service_requests_settles_check check ((settles_id is null) = (settles_amount is null) and settles_id is distinct from id);
-- facilities under repayment are brought up to date by the daily repayments job; purchased cheques already collected here
update limit_usages u set repaid_rials = least(u.amount_rials, (select coalesce(sum(c.amount), 0) from debt_cheques c where c.request_id = r.id and c.status = 'collected'))
  from service_requests r where r.usage_id = u.id and r.service = 'debt' and u.active;
