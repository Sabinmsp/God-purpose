-- Pillar mentors: each AI mentor keeps its own conversation. NULL is the
-- all-round Four Wins AI companion.
alter table ai_messages add column mentor text check (mentor in ('iris', 'rafa', 'hana', 'otto'));
create index ai_messages_mentor_idx on ai_messages (player_id, mentor, created_at desc);
