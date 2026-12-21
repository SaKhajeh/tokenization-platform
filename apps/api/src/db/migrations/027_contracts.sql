-- Doc 10 §2: contracts after the committee, signing, multiple-use contracts, debt purchase, payouts and guarantees.

-- the request: debt terms, signing slots, the in-person record, the multiple-use contract it draws on
alter table service_requests add column debt jsonb;                 -- scoring: ceiling, max_months, valid_to; rate_bps by the fund manager
alter table service_requests add column slots jsonb;                -- [{ at: ISO timestamp, place }] proposed by the expert
alter table service_requests add column slot_chosen int;
alter table service_requests add column slot_at timestamptz;
alter table service_requests add column in_person_by uuid references users(id);
alter table service_requests add column in_person_at timestamptz;
alter table service_requests add column received jsonb;             -- what was handed over in person (summary)
alter table service_requests add column framework_id uuid;          -- the multiple-use contract this request draws on

-- the fund's identity, arbitrator and default rates for the templates; versioned like the rates
create table contract_settings (
  version    int primary key,
  data       jsonb not null,
  note       text,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table contracts (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  request_id    uuid references service_requests(id),
  contract_no   text unique,                                          -- CT-<Jalali year>-nnnnn, given when created
  template      text not null,
  template_version int,
  role          text not null default 'main' check (role in ('main','framework')),
  status        text not null default 'draft' check (status in ('draft','review','published','signed','final','cancelled')),
  committee     jsonb not null default '{}',                          -- locked values (money as decimal strings)
  manual        jsonb not null default '{}',                          -- what the expert typed
  collateral    jsonb not null default '[]',                          -- [{ kind, amount?, qty?, note? }]
  version       int not null default 0,
  document_id   uuid references documents(id),                       -- the Word file of the latest version
  prepared_by   uuid references users(id),
  approved_by   uuid references users(id),
  approved_at   timestamptz,
  return_note   text,
  signed_by     uuid references users(id),
  signed_at     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (approved_by is null or prepared_by is null or approved_by <> prepared_by)
);
create index contracts_org_idx on contracts (org_id);
create index contracts_request_idx on contracts (request_id);

create table contract_versions (
  contract_id uuid not null references contracts(id),
  version     int not null,
  field_values jsonb not null,
  document_id uuid not null references documents(id),
  created_by  uuid not null references users(id),
  created_at  timestamptz not null default now(),
  primary key (contract_id, version)
);

-- «قرارداد دفعات»: a multiple-use contract; its ceiling ≤ the credit limit, every draw reduces both
create table frameworks (
  id           uuid primary key,
  org_id       uuid not null references orgs(id),
  kind         text not null check (kind in ('services','guarantee')),
  ceiling      bigint not null check (ceiling > 0),
  valid_to     date not null,
  contract_id  uuid references contracts(id),
  request_id   uuid references service_requests(id),
  status       text not null default 'pending' check (status in ('pending','signed','active','closed')),
  activated_by uuid references users(id),
  activated_at timestamptz,
  created_at   timestamptz not null default now()
);
create index frameworks_org_idx on frameworks (org_id);
alter table service_requests add constraint service_requests_framework_fk foreign key (framework_id) references frameworks(id);

create table framework_draws (
  id           uuid primary key,
  framework_id uuid not null references frameworks(id),
  request_id   uuid not null references service_requests(id),
  amount       bigint not null check (amount > 0),
  released_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (framework_id, request_id)
);

create table debt_cheques (
  id          uuid primary key,
  request_id  uuid not null references service_requests(id),
  org_id      uuid not null references orgs(id),
  issuer      text not null,
  issuer_id   text,
  bank        text not null,
  sayad       text not null check (sayad ~ '^[0-9]{16}$'),
  due_on      date not null,
  amount      bigint not null check (amount > 0),
  image_ids   uuid[] not null default '{}',
  status      text not null default 'draft' check (status in ('draft','sent','ok','fix','out','collected','bounced')),
  reason      text,
  reviewed_by uuid references users(id),
  created_at  timestamptz not null default now(),
  unique (request_id, sayad)
);
create index debt_cheques_org_idx on debt_cheques (org_id);

create table collateral_receipts (
  id          uuid primary key,
  org_id      uuid not null references orgs(id),
  request_id  uuid references service_requests(id),
  contract_id uuid references contracts(id),
  kind        text not null,
  amount      bigint,
  qty         int,
  note        text,
  received_by uuid not null references users(id),
  received_at timestamptz not null default now(),
  status      text not null default 'held' check (status in ('held','returned')),
  returned_by uuid references users(id),
  returned_at timestamptz
);
create index collateral_receipts_org_idx on collateral_receipts (org_id);

create table service_payouts (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),                    -- the company paid
  request_id    uuid not null references service_requests(id),
  purpose       text not null check (purpose in ('debt_price','facility_first')),
  amount        bigint not null check (amount > 0),
  bank_account_id uuid not null references bank_accounts(id),
  iban          text not null,
  status        text not null default 'prepared' check (status in ('prepared','approved','sent','completed','failed','cancelled')),
  prepared_by   uuid not null references users(id),
  approved_by   uuid references users(id),
  sent_by       uuid references users(id),
  jibit_state   text,
  hold_entry_id uuid,
  send_entry_id uuid,
  fail_entry_id uuid,
  failure       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (approved_by is null or approved_by <> prepared_by)
);
create index service_payouts_status_idx on service_payouts (status);

create table guarantees (
  id            uuid primary key,
  org_id        uuid not null references orgs(id),
  request_id    uuid not null references service_requests(id),
  framework_id  uuid references frameworks(id),
  kind          text,
  amount        bigint not null check (amount > 0),
  beneficiary   text,
  due_on        date,
  deposit       bigint not null default 0,
  fee           bigint not null default 0,
  deposit_entry_id uuid,
  fee_entry_id  uuid,
  release_entry_id uuid,
  guarantee_no  text,
  issued_by     uuid references users(id),
  issued_at     timestamptz,
  status        text not null default 'pending_payment' check (status in ('pending_payment','paid','issued','returned')),
  returned_by   uuid references users(id),
  returned_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index guarantees_org_idx on guarantees (org_id);

-- VP letters: the contract type and whether the facility has a guarantor
alter table vp_letters add column contract_type text check (contract_type in ('jo''ale','qard'));
alter table vp_letters add column with_guarantor boolean;

-- notifications that ask for an action get a tick once done
alter table notifications add column action_key text;
alter table notifications add column done_at timestamptz;
create index notifications_action_idx on notifications (org_id, action_key) where action_key is not null and done_at is null;

-- tickets: the fund attaches files too (the column exists since 008; nothing to add)
create sequence contract_no_seq;
