-- Doc 10 C15: repayment of facilities — the contract's instalments, wallet payments and the cheques the fund holds.
create table facility_loans (
  request_id  uuid primary key references service_requests(id),
  org_id      uuid not null references orgs(id),
  contract_id uuid references contracts(id),
  rows        jsonb not null default '[]',                            -- [{ due, amount }] as the contract says, for the whole facility
  source      text not null default 'contract' check (source in ('contract','staff')),
  set_by      uuid references users(id),
  late_kind   text not null check (late_kind in ('daily','annual')),  -- daily: per thousand; annual: percent
  late_rate   text not null,
  pro_rata    boolean not null default false,                         -- the instalment sale divides late money between debt and penalty
  marks       text[] not null default '{}',                           -- staff tasks already made
  status      text not null default 'active' check (status in ('active','settled')),
  settled_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index facility_loans_org_idx on facility_loans (org_id);

create table instalment_cheques (
  id          uuid primary key,
  org_id      uuid not null references orgs(id),
  request_id  uuid not null references service_requests(id),
  bank        text not null,
  sayad       text not null unique check (sayad ~ '^[0-9]{16}$'),
  due_on      date not null,
  amount      bigint not null check (amount > 0),
  status      text not null default 'held' check (status in ('held','collected','bounced','returned')),
  reason      text,
  outcome_on  date,
  outcome_by  uuid references users(id),
  recorded_by uuid not null references users(id),
  tasked      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index instalment_cheques_request_idx on instalment_cheques (request_id);
create index instalment_cheques_org_idx on instalment_cheques (org_id);

create table facility_repayments (
  id          uuid primary key,
  org_id      uuid not null references orgs(id),
  request_id  uuid not null references service_requests(id),
  amount      bigint not null check (amount > 0),
  method      text not null check (method in ('wallet','cheque')),
  paid_on     date not null,
  cheque_id   uuid unique references instalment_cheques(id),
  entry_id    uuid,                                                   -- a wallet payment's ledger entry; a cheque is collected at the fund's bank
  recorded_by uuid not null references users(id),
  created_at  timestamptz not null default now(),
  check ((method = 'wallet') = (entry_id is not null)),
  check ((method = 'cheque') = (cheque_id is not null))
);
create index facility_repayments_request_idx on facility_repayments (request_id);
create index facility_repayments_org_idx on facility_repayments (org_id);

-- purchased cheques: when and by whom the outcome was recorded
alter table debt_cheques add column outcome_on date;
alter table debt_cheques add column outcome_by uuid references users(id);
alter table debt_cheques add column tasked boolean not null default false;
