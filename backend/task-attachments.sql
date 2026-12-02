begin;
-- Run after task-drafts.sql and require-student-password-change.sql.
alter table public.tasks
  add column attachment_path text,
  add column attachment_name text,
  add constraint task_attachment_pair check (
    (attachment_path is null and attachment_name is null) or
    (attachment_path is not null and attachment_path ~ '^[0-9a-f-]{36}$' and attachment_name is not null
      and char_length(attachment_name) between 1 and 255)
  );
grant insert (attachment_path, attachment_name), update (attachment_path, attachment_name) on public.tasks to authenticated;
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-attachments', 'task-attachments', false, 20971520);
create policy task_attachment_upload on storage.objects for insert to authenticated
with check (bucket_id = 'task-attachments' and name ~ '^[0-9a-f-]{36}$'
  and exists (select 1 from public.members where id = (select auth.uid()) and role = 'mentor')
  and (select public.portal_password_ready()));
create policy task_attachment_read on storage.objects for select to authenticated
using (bucket_id = 'task-attachments' and (select public.portal_password_ready()) and (
  exists (select 1 from public.members where id = (select auth.uid()) and role = 'mentor')
  or exists (select 1 from public.tasks where attachment_path = storage.objects.name)
));
create policy task_attachment_cleanup on storage.objects for delete to authenticated
using (bucket_id = 'task-attachments' and (select public.portal_password_ready())
  and exists (select 1 from public.members where id = (select auth.uid()) and role = 'mentor')
  and not exists (select 1 from public.tasks where attachment_path = storage.objects.name));
commit;
