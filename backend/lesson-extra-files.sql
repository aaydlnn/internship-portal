begin;
-- Run after require-student-password-change.sql. Additional files are independent
-- of the existing slide/link material and remain private to portal members.
create table public.lesson_extra_files (
  id uuid primary key,
  section text not null check (section ~ '^lesson-[1-6]-[12]$'),
  file_name text not null check (char_length(file_name) between 1 and 255),
  created_at timestamptz not null default now()
);
alter table public.lesson_extra_files enable row level security;
revoke all on public.lesson_extra_files from public, anon, authenticated;
grant select, insert, delete on public.lesson_extra_files to authenticated;
create policy lesson_extra_files_read on public.lesson_extra_files for select to authenticated
using ((select public.portal_password_ready()));
create function public.lesson_extra_file_exists(file_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from storage.objects
    where bucket_id = 'lesson-extra-files' and name = file_id::text);
$$;
revoke all on function public.lesson_extra_file_exists(uuid) from public, anon;
grant execute on function public.lesson_extra_file_exists(uuid) to authenticated;
create policy lesson_extra_files_insert on public.lesson_extra_files for insert to authenticated
with check ((select public.portal_password_ready()) and exists (
  select 1 from public.members where id = (select auth.uid()) and role = 'mentor'
) and public.lesson_extra_file_exists(lesson_extra_files.id));
create policy lesson_extra_files_delete on public.lesson_extra_files for delete to authenticated
using ((select public.portal_password_ready()) and exists (
  select 1 from public.members where id = (select auth.uid()) and role = 'mentor'
));
insert into storage.buckets (id, name, public, file_size_limit)
values ('lesson-extra-files', 'lesson-extra-files', false, 20971520);
create policy lesson_extra_upload on storage.objects for insert to authenticated
with check (bucket_id = 'lesson-extra-files' and name ~ '^[0-9a-f-]{36}$'
  and (select public.portal_password_ready()) and exists (
    select 1 from public.members where id = (select auth.uid()) and role = 'mentor'
  ));
create policy lesson_extra_read on storage.objects for select to authenticated
using (bucket_id = 'lesson-extra-files' and (select public.portal_password_ready()) and (
  exists (select 1 from public.members where id = (select auth.uid()) and role = 'mentor')
  or exists (select 1 from public.lesson_extra_files where id::text = storage.objects.name)
));
create policy lesson_extra_cleanup on storage.objects for delete to authenticated
using (bucket_id = 'lesson-extra-files' and (select public.portal_password_ready())
  and exists (select 1 from public.members where id = (select auth.uid()) and role = 'mentor')
  and not exists (select 1 from public.lesson_extra_files where id::text = storage.objects.name));
commit;
