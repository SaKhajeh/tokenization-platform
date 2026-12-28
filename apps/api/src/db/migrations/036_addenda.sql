-- Doc 10 C25: «الحاقیه» — the only way to change a contract after it is signed. Prepared by the expert, approved by another
-- person, signed by the company with OTP and, unless the fund decides otherwise, in person. The contract itself never changes.
create table contract_addenda (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  contract_id   uuid not null references contracts(id),
  seq           int not null,                                  -- «الحاقیه‌ی شماره‌ی …» of this contract
  title         text not null,
  reason        text not null,                                 -- for the fund only
  clauses       jsonb not null default '[]',                   -- [{ op: add|replace|remove, i?, was?, text? }]
  items         jsonb,                                         -- new instalments for the unpaid debt [{ due, amount }]
  valid_to      date,                                          -- a multiple-use contract's new end
  in_person     boolean not null default true,
  guarantors_ok boolean not null default false,                -- the guarantors' written consent to new instalments
  status        text not null default 'draft' check (status in ('draft','review','published','signed','final','declined','cancelled')),
  revision      int not null default 1,
  editors       uuid[] not null default '{}',                  -- none of them approves it
  prepared_by   uuid references users(id),
  approved_by   uuid references users(id),
  approved_at   timestamptz,
  return_note   text,
  content       jsonb,                                         -- the text as published; it does not move afterwards
  document_id   uuid references documents(id),
  signed_by     uuid references users(id),
  signed_at     timestamptz,
  company_note  text,
  final_by      uuid references users(id),
  final_on      date,                                          -- signed in person, or the digital signature's day
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (jsonb_array_length(clauses) > 0 or items is not null or valid_to is not null),
  check (approved_by is null or not (approved_by = any(editors)))
);
create index contract_addenda_org_idx on contract_addenda (org_id);
create unique index contract_addenda_seq_idx on contract_addenda (contract_id, seq) where status not in ('declined','cancelled');
create unique index contract_addenda_open_idx on contract_addenda (contract_id) where status in ('draft','review','published','signed');
alter table loan_actions add column addendum_id uuid unique references contract_addenda(id); -- new instalments that came by an addendum
