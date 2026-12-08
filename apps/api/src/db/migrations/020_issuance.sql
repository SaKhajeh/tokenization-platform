-- Issuance, disbursement, repayment and payouts (doc 09 S17–S20; plan/03 §1.7, §1.10–1.11).
alter table chain_txs drop constraint if exists chain_txs_purpose_check;
alter table chain_txs add constraint chain_txs_purpose_check
  check (purpose in ('register_identity','update_identity','revoke_identity','reinstate_identity','create_series','mint_batch','burn_batch'));

alter table series
  add column issue_date date,
  add column maturity_date date,
  add column issued_units bigint,
  add column issued_amount bigint,
  add column investor_total_per_unit bigint,
  add column applicant_total_per_unit bigint,
  add column spread_per_unit bigint,
  add column waterfall_order text check (waterfall_order in ('fund_first','investors_first','pro_rata')),
  add column series_id_hash text,
  add column token_symbol text,
  add column token_address text,
  add column issued_by uuid references users(id),
  add column issued_at timestamptz,
  add column defaulted_by uuid references users(id),
  add column defaulted_at timestamptz,
  add column default_reason text,
  add column notices_sent int[] not null default '{}';

alter table subscriptions add column allocation_entry_id uuid references journal_entries(id);

-- units per company, changed only when the on-chain movement is confirmed (plan/03 §1.7)
create table holdings (
  series_id uuid not null references series(id),
  org_id    uuid not null references orgs(id),
  units     bigint not null check (units >= 0),
  primary key (series_id, org_id)
);
create table unit_movements (
  id          uuid primary key,
  series_id   uuid not null references series(id),
  org_id      uuid not null references orgs(id),
  delta       bigint not null check (delta <> 0),
  kind        text not null check (kind in ('mint','burn')),
  ref_type    text not null,
  ref_id      uuid not null,
  chain_tx_id uuid references chain_txs(id),
  status      text not null default 'pending' check (status in ('pending','confirmed','failed')),
  created_at  timestamptz not null default now(),
  confirmed_at timestamptz
);
create index unit_movements_series_idx on unit_movements (series_id, status);

-- the money raised, paid to the project company's verified account (FR-CLS-4)
create table disbursements (
  id               uuid primary key,             -- also Jibit's recordTrackId
  series_id        uuid not null references series(id),
  org_id           uuid not null references orgs(id),
  amount           bigint not null check (amount > 0),
  bank_account_id  uuid not null references bank_accounts(id),
  destination_iban text not null,
  status           text not null default 'prepared',
  prepared_by      uuid not null references users(id),
  approved_by      uuid references users(id),
  sent_by          uuid references users(id),
  transfer_type    text,
  jibit_state      text,
  fail_reason      text,
  bank_reference   text,
  final_entry_id   uuid references journal_entries(id),
  closed_reason    text,
  created_at       timestamptz not null default now(),
  approved_at      timestamptz,
  sent_at          timestamptz,
  completed_at     timestamptz,
  updated_at       timestamptz not null default now(),
  check (approved_by is null or approved_by <> prepared_by)
);
create unique index disbursements_one_live on disbursements (series_id) where status in ('prepared','approved','sent','completed');

-- the project company's repayments from its wallet (FR-PAY-2)
create table repayments (
  id               uuid primary key,
  series_id        uuid not null references series(id),
  org_id           uuid not null references orgs(id),
  amount           bigint not null check (amount > 0),
  journal_entry_id uuid not null references journal_entries(id),
  paid_by          uuid not null references users(id),
  created_at       timestamptz not null default now()
);
create index repayments_series_idx on repayments (series_id, created_at);

create table payout_runs (
  id            uuid primary key,
  series_id     uuid not null references series(id),
  kind          text not null check (kind in ('maturity','default_distribution')),
  final         boolean not null,
  collected_total bigint not null,
  to_fund       bigint not null,
  to_investors  bigint not null,
  per_unit      bigint not null,
  status        text not null default 'prepared',
  prepared_by   uuid not null references users(id),
  approved_by   uuid references users(id),
  approved_at   timestamptz,
  spread_entry_id uuid references journal_entries(id),
  created_at    timestamptz not null default now(),
  check (approved_by is null or approved_by <> prepared_by)
);
create unique index payout_runs_one_open on payout_runs (series_id) where status = 'prepared';
create table payout_lines (
  id               uuid primary key,
  run_id           uuid not null references payout_runs(id),
  org_id           uuid not null references orgs(id),
  units            bigint not null,
  amount           bigint not null,
  journal_entry_id uuid references journal_entries(id)
);
create index payout_lines_org_idx on payout_lines (org_id);
