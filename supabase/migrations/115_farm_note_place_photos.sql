-- 115_farm_note_place_photos.sql
--
-- Field walk (Planting Calendar build 7, 2026-12-07): a note taken while
-- walking the rows stays with the row it was taken in, can carry photos, can
-- belong to a planting, and can be turned into a task. Additive only.
--
--   farm_notes.location_place / location_quadrant / location_rows
--       where the note was taken — the same three fields farm_tasks (106)
--       and plantings (112) use
--   farm_notes.planting_id   the planting the note is about (NULL = the row)
--   farm_notes.photo_urls    public storage URLs under item-photos/notes/
--   farm_notes.task_id       the task made from the note, so it is made once
--
-- RLS is unchanged (farm_notes_admin_all). No index: the table is tiny.
--
-- Rollback:
--   alter table farm_notes
--     drop column if exists task_id, drop column if exists photo_urls,
--     drop column if exists planting_id, drop column if exists location_rows,
--     drop column if exists location_quadrant, drop column if exists location_place;

alter table farm_notes
  add column if not exists location_place text,
  add column if not exists location_quadrant smallint,
  add column if not exists location_rows text,
  add column if not exists planting_id uuid references plantings(id) on delete set null,
  add column if not exists photo_urls text[] not null default '{}',
  add column if not exists task_id uuid references farm_tasks(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'farm_notes_location_place_check') then
    alter table farm_notes add constraint farm_notes_location_place_check
      check (location_place is null or location_place in ('farm', 'greenhouse', 'press', 'understudy'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'farm_notes_location_quadrant_check') then
    alter table farm_notes add constraint farm_notes_location_quadrant_check
      check (location_quadrant is null or (location_quadrant >= 1 and location_quadrant <= 20));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'farm_notes_location_rows_check') then
    alter table farm_notes add constraint farm_notes_location_rows_check
      check (location_rows is null or char_length(location_rows) <= 40);
  end if;
end $$;

comment on column farm_notes.planting_id is 'The planting the note is about (field walk). NULL = about the row / the farm.';
comment on column farm_notes.photo_urls is 'Public storage URLs (item-photos/notes/) of pictures taken with the note.';
comment on column farm_notes.task_id is 'The farm task made from this note, if any.';
