-- Doc 10 C24: access after the new capabilities.
-- When a capability first appeared here: a custom role made before that never had the chance to receive it.
create table capability_log (cap text primary key, added_at timestamptz not null default now());
insert into capability_log (cap, added_at) select x, '2000-01-01' from unnest(array['cases.view', 'limit.view', 'cases.comment', 'cases.assign', 'cases.docs', 'cases.fin', 'cases.visit', 'cases.visitReport', 'cases.score', 'cases.compliance', 'cases.decide', 'cases.adjust', 'inq.view', 'inq.ghazal', 'sr.view', 'sr.review', 'sr.committee', 'sr.contract', 'vp.view', 'vp.letters', 'vp.notice', 'consult.view', 'consult.act', 'apps.view', 'apps.review', 'apps.committee', 'inv.view', 'inv.decide', 'crowd.enable', 'series.view', 'series.prepare', 'series.publish', 'payout.prepare', 'payout.approve', 'kyb.decide', 'money.view', 'ledger.view', 'money.withdraw', 'money.withdrawApprove', 'money.deposits', 'fees.view', 'fees.waive', 'param.view', 'param.approve', 'param.rules', 'param.rates', 'param.tariff', 'param.method', 'param.calendar', 'tickets', 'tasks', 'chain.ops', 'jobs.run', 'admin.users', 'sr.visit', 'cases.original', 'limit.release', 'payout.cancel', 'kyb.view', 'money.withdrawReject', 'money.poll', 'money.depositsView', 'param.templates', 'tickets.view', 'chain.view']) x;

-- Some capabilities mixed reading with acting, or two roles' actions, so a custom role made from «auditor» could decide a
-- KYB case or prepare a payout. Each is split; `roles` are the built-in roles of the routes.
create table cap_split_034 (old text, cap text, roles text[]);
insert into cap_split_034 values
  ('sr.review', 'sr.review', '{analyst}'),
  ('sr.review', 'sr.visit', '{analyst,technical_expert}'),
  ('cases.docs', 'cases.docs', '{analyst}'),
  ('cases.docs', 'cases.original', '{analyst,technical_expert}'),
  ('cases.score', 'cases.score', '{analyst}'),
  ('cases.score', 'limit.release', '{analyst,fund_manager}'),
  ('contract.draft', 'contract.draft', '{analyst}'),
  ('contract.draft', 'guarantee.return', '{analyst,finance_officer}'),
  ('srpay.prepare', 'srpay.prepare', '{finance_officer}'),
  ('srpay.prepare', 'srpay.view', '{finance_officer,finance_manager,fund_manager,auditor}'),
  ('srpay.prepare', 'srpay.cancel', '{finance_officer,finance_manager,fund_manager}'),
  ('payout.prepare', 'payout.prepare', '{finance_officer}'),
  ('payout.prepare', 'payout.cancel', '{finance_officer,fund_manager}'),
  ('kyb.decide', 'kyb.decide', '{compliance_officer}'),
  ('kyb.decide', 'kyb.view', '{compliance_officer,super_admin,auditor}'),
  ('money.withdraw', 'money.withdraw', '{finance_officer}'),
  ('money.withdraw', 'money.withdrawReject', '{finance_officer,compliance_officer}'),
  ('money.withdraw', 'money.poll', '{finance_officer,super_admin}'),
  ('money.deposits', 'money.deposits', '{compliance_officer}'),
  ('money.deposits', 'money.depositsView', '{finance_officer,compliance_officer,auditor,super_admin}'),
  ('param.tariff', 'param.tariff', '{fund_manager}'),
  ('param.tariff', 'param.templates', '{fund_manager,credit_manager,super_admin}'),
  ('tickets', 'tickets', '{analyst,technical_expert,fund_manager,compliance_officer,finance_officer,tokenisation_officer,super_admin}'),
  ('tickets', 'tickets.view', '{analyst,technical_expert,fund_manager,compliance_officer,finance_officer,tokenisation_officer,super_admin,auditor}'),
  ('chain.ops', 'chain.ops', '{tokenisation_officer,super_admin}'),
  ('chain.ops', 'chain.view', '{tokenisation_officer,super_admin,auditor}'),
  ('contract.view', 'contract.view', '{analyst,credit_manager,fund_manager,finance_officer,finance_manager,compliance_officer,auditor}'),
  ('contract.view', 'ctype.view', '{analyst,credit_manager,fund_manager,compliance_officer,auditor}');
create table cap_rows_034 as
  with recursive root as (
    select key, based_on, created_at from custom_roles
    union all select r.key, c.based_on, r.created_at from root r join custom_roles c on c.key = r.based_on)
  select p.role, s.cap, p.granted, p.updated_by, p.updated_at,
    -- copied when the custom role was made (the same moment), not decided by a person: only what the source role may do
    exists (select 1 from custom_roles c where c.key = p.role and c.created_at = p.updated_at) as copied,
    exists (select 1 from root r where r.key = p.role and (r.based_on = any(s.roles) or (r.based_on = 'credit_manager' and 'analyst' = any(s.roles)))) as fits
  from role_permissions p join cap_split_034 s on s.old = p.cap;
delete from role_permissions p using cap_rows_034 x where p.role = x.role and p.cap = x.cap and x.copied and not x.fits;
insert into role_permissions (role, cap, granted, updated_by, updated_at)
  select role, cap, granted, updated_by, updated_at from cap_rows_034 where not copied or fits on conflict (role, cap) do nothing;
drop table cap_rows_034;
drop table cap_split_034;

-- Doc 10 C23: one company's text. The standard text of the contract's type stays as it is; the changed copy is here.
create table contract_texts (
  contract_id uuid primary key references contracts(id),
  file        bytea not null,                                         -- the Word file with its blanks
  editors     uuid[] not null default '{}',                           -- none of them approves the contract
  updated_at  timestamptz not null default now()
);
alter table contracts add column text_revision int not null default 0;  -- raised by every change of the text
alter table contract_versions add column text_revision int not null default 0;
