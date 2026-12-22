-- Doc 10, phase D/E: the amounts a contract was made with (they are paid as signed, not recalculated later), and the
-- contract of a crowdfunding application (the internal jo'ale, C1), which has no service request.
alter table contracts add column terms jsonb;                                  -- { face, price } (debt) · { deposit, fee, due_on } (guarantee), money as decimal strings
alter table contracts add column application_id uuid references applications(id);
create unique index contracts_one_per_application on contracts (application_id) where application_id is not null and status <> 'cancelled';
alter table contracts add constraint contracts_owner_check check ((request_id is null) <> (application_id is null)) not valid;
