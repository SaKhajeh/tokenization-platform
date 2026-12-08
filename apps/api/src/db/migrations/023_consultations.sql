-- Doc 09 S27 (phase 4b): consultation bookings on the Solar Hijri calendar and the fund's official holidays.

-- Official holidays the calendar closes (Thursdays and Fridays are always closed). Lunar holidays can move a day by the
-- official calendar, so the fund's administrators correct this list. Seeded: Dey–Esfand 1405 (the date-holidays library,
-- country IR, as in the approved simulator) and the fixed Nowruz holidays of 1406.
create table holidays (
  date       date primary key,
  title      text not null check (length(title) between 2 and 200),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
insert into holidays (date, title) values
  ('2026-12-22', 'ولادت امام علی (ع)'),
  ('2027-01-05', 'مبعث پیامبر اکرم (ص)'),
  ('2027-01-23', 'ولادت حضرت قائم (عج)'),
  ('2027-02-11', 'پیروزی انقلاب اسلامی'),
  ('2027-02-28', 'شهادت حضرت علی (ع)'),
  ('2027-03-09', 'عید فطر'),
  ('2027-03-10', 'تعطیل به مناسبت عید فطر'),
  ('2027-03-20', 'ملی شدن صنعت نفت'),
  ('2027-03-21', 'عید نوروز'),
  ('2027-03-22', 'عید نوروز'),
  ('2027-03-23', 'عید نوروز'),
  ('2027-03-24', 'عید نوروز'),
  ('2027-04-01', 'روز جمهوری اسلامی'),
  ('2027-04-02', 'روز طبیعت');

create sequence consultation_no_seq;
create table consultations (
  id              uuid primary key,
  consult_no      text not null unique,
  org_id          uuid not null references orgs(id),
  booked_by       uuid not null references users(id),
  topic           text not null check (topic in ('services','case','investment','other')),
  mode            text not null check (mode in ('phone','online','office')),
  note            text,
  date            date not null,
  slot            text not null check (slot in ('09','10','11','14','15')),
  status          text not null default 'requested' check (status in ('requested','confirmed','done','no_show','cancelled')),
  expert_id       uuid references users(id),
  staff_note      text,
  confirmed_at    timestamptz,
  outcome_note    text,
  closed_by       uuid references users(id),
  closed_at       timestamptz,
  cancelled_by    uuid references users(id),
  cancel_reason   text,
  reminder_sent_at timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (status <> 'cancelled' or cancel_reason is not null)
);
-- one booking per slot, and one open booking per company
create unique index consultations_one_per_slot on consultations (date, slot) where status in ('requested','confirmed');
create unique index consultations_one_open on consultations (org_id) where status in ('requested','confirmed');
create index consultations_date_idx on consultations (date, status);
