-- "Done?" after a focus timer. When you answer "not yet", the app remembers it for the timers you have run on that
-- task so far, so it does not ask again until you give the task more time. "Yes" needs no column: the task is done.
alter table focus_sessions add column not_yet_at timestamptz;
