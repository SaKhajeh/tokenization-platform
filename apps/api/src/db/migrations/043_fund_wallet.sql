-- The fund's bank accounts and wallet (doc 10 C32–C33).
create table fund_accounts (
  id             uuid primary key,
  iban           text not null check (iban ~ '^IR[0-9]{24}$'),
  title          text not null,
  bank_name      text,
  deposit_number text,
  owner_names    jsonb not null default '[]',
  matched        boolean,                       -- Jibit: this IBAN belongs to the fund
  connected      boolean not null default false, -- Jibit Cobank serves it (deposits are read, transfers can be sent)
  deposit_match  text not null default 'source_account' check (deposit_match in ('pay_id','source_account')),
  receives       boolean not null default false,
  pays           boolean not null default false,
  main_in        boolean not null default false, -- the one companies are told to pay into
  main_out       boolean not null default false, -- the first one payments leave from
  status         text not null check (status in ('proposed','active','rejected','disabled')),
  proposed_by    uuid references users(id),      -- null: the account of the server settings
  decided_by     uuid references users(id),
  decided_at     timestamptz,
  decision_note  text,
  change         jsonb,                          -- a proposed change of an active account, until it is decided
  change_by      uuid references users(id),
  bank_balance   bigint,
  bank_balance_at timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (decided_by is null or proposed_by is null or decided_by <> proposed_by),
  check (not main_in or receives), check (not main_out or pays)
);
create unique index fund_accounts_live_iban on fund_accounts (iban) where status in ('proposed','active');
create unique index fund_accounts_main_in on fund_accounts ((true)) where main_in and status = 'active';
create unique index fund_accounts_main_out on fund_accounts ((true)) where main_out and status = 'active';

-- one ledger account for each bank account
alter table ledger_accounts add column fund_account_id uuid references fund_accounts(id);
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'ledger_accounts'::regclass and contype = 'u';
  execute format('alter table ledger_accounts drop constraint %I', c);
end $$;
alter table ledger_accounts add constraint ledger_accounts_one unique nulls not distinct (owner_type, owner_id, kind, series_id, fund_account_id);

create table fund_transfers (
  id              uuid primary key,              -- also Jibit's recordTrackId
  seq             bigint generated always as identity,
  kind            text not null check (kind in ('out','internal','to_wallet','record_in','record_out')),
  pocket          text not null default 'wallet' check (pocket in ('wallet','income','vat','platform')),
  amount          bigint not null check (amount > 0),
  from_account_id uuid references fund_accounts(id),
  to_account_id   uuid references fund_accounts(id),
  payee_iban      text,
  payee_name      text,
  payee_bank      text,
  payee_owners    jsonb not null default '[]',
  reason          text not null,
  reference       text,
  happened_on     date,
  document_id     uuid references documents(id),
  status          text not null default 'prepared' check (status in ('prepared','approved','sent','completed','failed','cancelled','reverted')),
  prepared_by     uuid not null references users(id),
  approved_by     uuid references users(id),
  approved_at     timestamptz,
  sent_by         uuid references users(id),
  sent_at         timestamptz,
  completed_at    timestamptz,
  transfer_type   text,
  jibit_state     text,
  fail_reason     text,
  bank_reference  text,
  closed_reason   text,
  hold_entry_id   uuid references journal_entries(id),
  final_entry_id  uuid references journal_entries(id),
  arrived_at      timestamptz,                   -- internal: seen in the other account
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (approved_by is null or approved_by <> prepared_by),
  check (kind not in ('out','internal') or payee_iban is not null),
  check (kind <> 'internal' or to_account_id is not null),
  check (kind not in ('record_in','record_out') or (happened_on is not null and document_id is not null))
);
create index fund_transfers_status_idx on fund_transfers (status, created_at);

alter table bank_statement_lines add column fund_account_id uuid references fund_accounts(id), add column fund_transfer_id uuid references fund_transfers(id);
alter table withdrawals add column from_account_id uuid references fund_accounts(id);
alter table service_payouts add column from_account_id uuid references fund_accounts(id);
alter table disbursements add column from_account_id uuid references fund_accounts(id);
