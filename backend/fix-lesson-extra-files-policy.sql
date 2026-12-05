-- Correct the upload policy for existing projects.
begin;
create function public.lesson_extra_file_exists(file_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from storage.objects
    where bucket_id = 'lesson-extra-files' and name = file_id::text);
$$;
revoke all on function public.lesson_extra_file_exists(uuid) from public, anon;
grant execute on function public.lesson_extra_file_exists(uuid) to authenticated;
alter policy lesson_extra_files_insert on public.lesson_extra_files
with check ((select public.portal_password_ready()) and exists (
  select 1 from public.members where id = (select auth.uid()) and role = 'mentor'
) and public.lesson_extra_file_exists(lesson_extra_files.id));
commit;
