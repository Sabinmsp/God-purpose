-- Phone data for the forecast: daily steps and total screen time sit beside the
-- rest of the day's check-in. Additive; every field stays optional and nothing
-- here awards XP. Row-level security on the table is already on.
alter table wellbeing_checkins
  add column steps          integer check (steps between 0 and 200000),
  add column screen_minutes integer check (screen_minutes between 0 and 1440);
