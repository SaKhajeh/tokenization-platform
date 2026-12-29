-- Doc 11: what each person has finished in the guide (tours, lessons, practices). No business data.
create table guide_progress (
  user_id uuid not null references users(id),
  item text not null,
  state text not null check (state in ('done', 'skipped')),
  updated_at timestamptz not null default now(),
  primary key (user_id, item)
);

-- The super admin may change the fund's details for contracts but could not open the page: reading them was part of
-- «دیدن قراردادها». It is now a permission of its own; what the fund decided for the old one stays for the new one.
insert into role_permissions (role, cap, granted, updated_by) select role, 'contract.settingsView', granted, updated_by from role_permissions where cap = 'contract.view'
  on conflict do nothing;
insert into capability_log (cap, added_at) values ('contract.settingsView', '2000-01-01') on conflict do nothing;
