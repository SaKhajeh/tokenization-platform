-- Doc 10 C8: the crowdfunding contract's signing in person gets a time like the others. Its request keeps no such state
-- (the application goes on by its own machine), so the times are the contract's; while it is 'signed':
-- slots null = the expert proposes; slots without slot_chosen = the company picks; slot_chosen = the meeting is set.
alter table contracts add column slots jsonb, add column slot_chosen int, add column slot_at timestamptz,
  add constraint contracts_slots_check check ((slot_chosen is null) = (slot_at is null) and (slot_chosen is null or slots is not null));
