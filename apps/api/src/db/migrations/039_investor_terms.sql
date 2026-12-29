-- Doc 10 C26: what an investor accepts («شرایط پذیره‌نویسی»): the text as sent for publication. It is part of terms_hash
-- and does not move afterwards. Null for earlier offerings.
alter table series add column investor_text jsonb;

-- Doc 10 C26: the contract with a company financed by crowdfunding is a facility like the others: instalments, late
-- penalty, called debt, addenda. Its loan is keyed by the application instead of a service request.
alter table facility_loans drop constraint facility_loans_request_id_fkey;
alter table facility_loans add column application_id uuid references applications(id);
alter table facility_loans add constraint facility_loans_application_check check (application_id is null or application_id = request_id);
alter table facility_loans add column service_request_id uuid generated always as (case when application_id is null then request_id end) stored references service_requests(id);
alter table facility_loans drop constraint facility_loans_source_check;
alter table facility_loans add constraint facility_loans_source_check check (source in ('contract','staff','series')); -- series: from the issue date, for what was raised
alter table instalment_cheques  drop constraint instalment_cheques_request_id_fkey,  add constraint instalment_cheques_loan_fkey  foreign key (request_id) references facility_loans(request_id);
alter table facility_repayments drop constraint facility_repayments_request_id_fkey, add constraint facility_repayments_loan_fkey foreign key (request_id) references facility_loans(request_id);
alter table outside_payments    drop constraint outside_payments_request_id_fkey,    add constraint outside_payments_loan_fkey    foreign key (request_id) references facility_loans(request_id);
alter table service_payouts     drop constraint service_payouts_settle_request_id_fkey, add constraint service_payouts_settle_loan_fkey foreign key (settle_request_id) references facility_loans(request_id);
