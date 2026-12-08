-- Doc 09 S25 (phase 4): the fund manager's rates per service (fee, profit rate, annual guarantee fee), versioned like the rules.
create table service_rates (
  version    int primary key,
  bps        jsonb not null,
  note       text,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
