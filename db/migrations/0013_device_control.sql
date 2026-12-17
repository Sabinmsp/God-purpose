-- A device token can read the small device-state answer. It can ALSO press the three buttons
-- (start/pause/resume, stop, complete) only if you tick "let the buttons control the app" when you
-- create it. Existing tokens stay read-only.
alter table device_tokens add column can_control boolean not null default false;
