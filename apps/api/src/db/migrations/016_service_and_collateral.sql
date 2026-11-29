-- Fund answers, 2026-11-28 (doc 07 D-C40): the company sees its guarantee and facility ceilings per collateral and asks
-- for a service on that basis; each request states the service type and the collateral offered.
alter table applications add column service_type text not null default 'guarantee' check (service_type in ('guarantee','facility'));
alter table applications add column collateral text not null default 'cheque' check (collateral in ('cheque','mortgage_2','mortgage_1'));
alter table application_limit_checks add column service_type text;
alter table application_limit_checks add column collateral text;
