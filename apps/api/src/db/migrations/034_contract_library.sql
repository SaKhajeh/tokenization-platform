-- Doc 10 C22: the contract library. The fund's fourteen texts become types whose text and rules it changes by versions.
create table contract_types (
  id         text primary key,                                       -- a built-in family's id, or a uuid
  base       text not null check (base in ('fs','gm','gs','debt','ij','ip','ii','iq','cj','cq','vj','vjn','vq','vqn')),
  builtin    boolean not null default false,
  retired    boolean not null default false,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create table contract_type_versions (
  type_id      text not null references contract_types(id),
  version      int not null,
  title        text not null,
  status       text not null default 'draft' check (status in ('draft','review','approved','cancelled')),
  file         bytea,                                                -- null: the file shipped with the platform
  rules        jsonb,                                                -- null: the family's own rules
  compared_to  jsonb,                                                -- { type_id, version } this text was started from
  revision     int not null default 1,                               -- raised by every change of a draft
  note         text,                                                 -- why it was changed
  return_note  text,
  editors      uuid[] not null default '{}',                         -- everyone who changed the draft; none of them approves it
  submitted_by uuid references users(id),
  submitted_at timestamptz,
  approved_by  uuid references users(id),
  approved_at  timestamptz,
  created_at   timestamptz not null default now(),
  primary key (type_id, version),
  check (approved_by is null or not (approved_by = any(editors)))
);
create unique index contract_type_versions_open_idx on contract_type_versions (type_id) where status in ('draft','review');
create table contract_type_defaults (
  slot    text primary key,
  type_id text not null references contract_types(id),
  set_by  uuid not null references users(id),
  set_at  timestamptz not null default now()
);

insert into contract_types (id, base, builtin) select x, x, true from unnest(array['fs','gm','gs','debt','ij','ip','ii','iq','cj','cq','vj','vjn','vq','vqn']) x;
insert into contract_type_versions (type_id, version, title, status) values
  ('fs', 1, 'خدمات مالی به دفعات', 'approved'), ('gm', 1, 'ضمانت‌نامه به دفعات', 'approved'), ('gs', 1, 'ضمانت‌نامه‌ی تکی', 'approved'),
  ('debt', 1, 'خرید دین', 'approved'), ('ij', 1, 'جعاله‌ی داخلی', 'approved'), ('ip', 1, 'مشارکت مدنی داخلی', 'approved'),
  ('ii', 1, 'فروش اقساطی داخلی', 'approved'), ('iq', 1, 'قرض‌الحسنه‌ی داخلی', 'draft'), ('cj', 1, 'جعاله‌ی خط اعتباری صندوق نوآوری', 'approved'),
  ('cq', 1, 'قرض‌الحسنه‌ی نمونه‌سازی خط اعتباری', 'approved'), ('vj', 1, 'جعاله‌ی معاونت (با ضامن)', 'approved'),
  ('vjn', 1, 'جعاله‌ی معاونت (بدون ضامن)', 'approved'), ('vq', 1, 'قرض‌الحسنه‌ی معاونت (با ضامن)', 'approved'), ('vqn', 1, 'قرض‌الحسنه‌ی معاونت (بدون ضامن)', 'approved');

-- a contract keeps the version it was made from, and that version's title
update contracts set template_version = 1;
alter table contracts alter column template_version set default 1;
alter table contracts alter column template_version set not null;
alter table contracts add column title text;
alter table contracts add constraint contracts_type_fk foreign key (template, template_version) references contract_type_versions (type_id, version);
