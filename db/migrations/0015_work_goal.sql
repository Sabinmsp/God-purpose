-- Settings you can change in the app without reflashing the board: the daily focused-work goal (minutes) and how much
-- you can save each week (cents). Defaults: 8 hours and A$200.
alter table lifeos_settings add column work_goal_minutes integer not null default 480 check (work_goal_minutes between 30 and 960);
alter table lifeos_settings add column weekly_saving_cents integer not null default 20000 check (weekly_saving_cents between 0 and 100000000);
