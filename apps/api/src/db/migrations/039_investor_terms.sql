-- Doc 10 C26: what an investor accepts («شرایط پذیره‌نویسی»): the text as sent for publication, with the fund's income and
-- the services it is paid for. It is part of terms_hash and does not move afterwards. Null for earlier offerings.
alter table series add column investor_text jsonb;
