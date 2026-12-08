-- Doc 09 S28 (phase 4c): letters of the Vice Presidency for Science and Technology, the short case, the credit improver.
create table vp_letters (
  id                  uuid primary key,
  national_id         text not null check (national_id ~ '^\d{11}$'),
  org_id              uuid references orgs(id),           -- linked when a company with this national ID exists
  letter_no           text not null check (length(letter_no) between 1 and 60),
  letter_date         date not null,
  service             text not null check (service in ('prototype','preindustrial','industrial','growth','contract','leasing','istisna','guarantee')),
  amount_rials        bigint not null check (amount_rials > 0),
  mode                text not null check (mode in ('limit','specified')),
  improver_required   boolean not null default false,
  improver_note       text,
  letter_document_id  uuid references documents(id),
  status              text not null default 'registered' check (status in ('registered','short_review','short_returned','started','rejected','cancelled')),
  -- the short case (mode specified): slot → document id of the company's upload
  short_docs          jsonb not null default '{}',
  short_submitted_by  uuid references users(id),
  short_submitted_at  timestamptz,
  short_note          text,                                 -- the fund's message when it returns the short case
  short_approved_by   uuid references users(id),
  short_approved_at   timestamptz,
  -- the credit improver
  improver            jsonb,                                -- {name, nid, kind, document_id}
  improver_status     text not null default 'none' check (improver_status in ('none','submitted','accepted','returned')),
  improver_note_fund  text,
  improver_decided_by uuid references users(id),
  improver_deadline   date,
  -- the request it started
  service_request_id  uuid references service_requests(id),
  -- rejection and the notice to the Vice Presidency (task: the fund manager's signature, «سامانه‌ی خدمت», the reference)
  reject_reason       text,
  rejected_at         timestamptz,
  notice_signed       boolean not null default false,
  notice_sent         boolean not null default false,
  notice_ref          text,
  notice_closed_by    uuid references users(id),
  notice_closed_at    timestamptz,
  cancel_reason       text,
  registered_by       uuid not null references users(id),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (status <> 'rejected' or reject_reason is not null),
  check (status <> 'cancelled' or cancel_reason is not null)
);
create index vp_letters_nid_idx on vp_letters (national_id);
create index vp_letters_org_idx on vp_letters (org_id);
-- one live letter per company and service
create unique index vp_letters_one_live on vp_letters (national_id, service) where status in ('registered','short_review','short_returned');

alter table service_requests add column vp_letter_id uuid references vp_letters(id);
