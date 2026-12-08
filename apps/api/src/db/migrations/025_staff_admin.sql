-- Doc 09 S11 (phase 5): staff administration — custom roles, the permission matrix, suspension, substitutes,
-- approval chains (task routing), separation-of-duty settings, parameter changes with a second approver.

-- custom roles; staff_roles accepts a base role or a custom one (checked by the API)
create table custom_roles (
  key        text primary key check (key ~ '^custom_[a-z0-9_]{1,40}$'),
  title      text not null check (length(title) between 2 and 100),
  based_on   text,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
alter table staff_roles drop constraint staff_roles_role_check;
alter table staff_roles add constraint staff_roles_role_check check (role ~ '^[a-z][a-z0-9_]{1,59}$');

-- the matrix: an explicit grant or revoke of a capability for a role (absent = the routes' built-in roles)
create table role_permissions (
  role       text not null,
  cap        text not null,
  granted    boolean not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now(),
  primary key (role, cap)
);

-- suspension (the person keeps their account; staff access stops)
create table staff_profiles (
  user_id        uuid primary key references users(id),
  suspended_at   timestamptz,
  suspended_by   uuid references users(id),
  suspend_reason text
);

-- a substitute acts with the absent person's roles for a period, on the strength of the delegation letter
create table substitutions (
  id                 uuid primary key,
  absent_user_id     uuid not null references users(id),
  substitute_user_id uuid not null references users(id),
  from_date          date not null,
  to_date            date not null,
  letter_document_id uuid not null references documents(id),
  note               text,
  created_by         uuid not null references users(id),
  created_at         timestamptz not null default now(),
  ended_by           uuid references users(id),
  ended_at           timestamptz,
  check (absent_user_id <> substitute_user_id),
  check (from_date <= to_date)
);
create index substitutions_sub_idx on substitutions (substitute_user_id);

-- approval chains: who receives each workflow step's task and how long it has (absent = the built-in default)
create table workflow_routes (
  key        text primary key,
  role       text not null,
  due_hours  int not null check (due_hours between 1 and 2000),
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);
alter table tasks add column escalated_at timestamptz;

-- separation-of-duty settings (absent = the rule's default)
create table sod_settings (
  key        text primary key,
  enabled    boolean not null,
  updated_by uuid references users(id),
  updated_at timestamptz not null default now()
);

-- parameter changes waiting for a second approver (when the "param2" rule is on)
create table param_changes (
  id          uuid primary key,
  kind        text not null check (kind in ('service_rules','service_rates')),
  payload     jsonb not null,
  note        text,
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  proposed_by uuid not null references users(id),
  proposed_at timestamptz not null default now(),
  decided_by  uuid references users(id),
  decided_at  timestamptz,
  decision_note text,
  check (decided_by is null or decided_by <> proposed_by)
);
create unique index param_changes_one_pending on param_changes (kind) where status = 'pending';

-- the audit trail records whom a substitute acted for (covered by the hash when present)
alter table audit_log add column on_behalf_of uuid;
