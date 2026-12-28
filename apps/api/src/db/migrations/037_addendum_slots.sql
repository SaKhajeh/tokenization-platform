-- Doc 10 C25: the addendum's signing in person gets a time like the contract's own (C8): the expert proposes times,
-- the company picks one. 'signed' = accepted by the company, no times proposed yet (so addenda already there go on).
alter table contract_addenda drop constraint contract_addenda_status_check;
alter table contract_addenda add constraint contract_addenda_status_check
  check (status in ('draft','review','published','signed','slot_pick','in_person','final','declined','cancelled'));
alter table contract_addenda add column slots jsonb, add column slot_chosen int, add column slot_at timestamptz;
drop index contract_addenda_open_idx;
create unique index contract_addenda_open_idx on contract_addenda (contract_id) where status in ('draft','review','published','signed','slot_pick','in_person');
