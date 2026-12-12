begin;

update storage.buckets set allowed_mime_types = array[
  'application/pdf', 'image/jpeg', 'image/png', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
] where id = 'internship-files';

alter table public.submissions add column file_removed_at timestamptz;
alter table public.submissions drop constraint submissions_check;
alter table public.submissions drop constraint submissions_check1;
alter table public.submissions add constraint submissions_content_check
  check (trim(answer) <> '' or file_path is not null or file_removed_at is not null);
alter table public.submissions add constraint submissions_file_check check (
  (file_path is null and file_name is null) or
  (file_path is not null and file_name is not null and char_length(trim(file_name)) between 1 and 255
    and file_path ~ ('^' || student_id::text || '/[0-9a-f-]{36}$'))
);

create table public.submission_file_history (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  student_id uuid not null references auth.users(id) on delete cascade,
  file_path text not null unique,
  file_name text not null,
  uploaded_at timestamptz not null default now()
);
alter table public.submission_file_history enable row level security;
revoke all on public.submission_file_history from public, anon, authenticated;
grant select on public.submission_file_history to authenticated;
create policy submission_history_read on public.submission_file_history for select to authenticated
using ((select public.portal_password_ready()) and exists (
  select 1 from public.members m where m.id = auth.uid()
    and (m.role in ('mentor','viewer') or (m.role = 'student' and m.id = submission_file_history.student_id))
));
insert into public.submission_file_history(submission_id,student_id,file_path,file_name,uploaded_at)
select id,student_id,file_path,file_name,submitted_at from public.submissions where file_path is not null
on conflict (file_path) do nothing;

-- Preserve a record immediately whenever a submission first gains a file.
create function public.record_submission_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.file_path is not null then
    insert into public.submission_file_history(submission_id,student_id,file_path,file_name)
    values (new.id,new.student_id,new.file_path,new.file_name) on conflict (file_path) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.record_submission_file() from public, anon, authenticated;
create trigger record_submission_file after insert or update of file_path on public.submissions
for each row execute function public.record_submission_file();

-- A student may remove or replace only their own current attachment. The
-- previous object remains private and recorded in submission_file_history.
create function public.replace_submission_file(submission_id uuid, new_path text, new_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_row public.submissions%rowtype;
begin
  if not public.portal_password_ready() or not exists (
    select 1 from public.members where id=auth.uid() and role='student'
  ) then raise exception 'Student access required' using errcode='42501'; end if;
  select * into current_row from public.submissions where id=submission_id and student_id=auth.uid() for update;
  if not found then raise exception 'Submission not found' using errcode='42501'; end if;
  if (new_path is null) <> (new_name is null) then raise exception 'Invalid attachment'; end if;
  if new_path is not null then
    if new_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}$')
       or char_length(trim(new_name)) not between 1 and 255
       or not exists (select 1 from storage.objects where bucket_id='internship-files' and name=new_path)
       or exists (select 1 from public.submission_file_history where file_path=new_path) then
      raise exception 'Invalid or missing attachment';
    end if;
  end if;
  if current_row.file_path is not null then
    insert into public.submission_file_history(submission_id,student_id,file_path,file_name,uploaded_at)
    values (current_row.id,current_row.student_id,current_row.file_path,current_row.file_name,current_row.submitted_at)
    on conflict (file_path) do nothing;
  end if;
  update public.submissions set file_path=new_path,file_name=new_name,
    file_removed_at=case when new_path is null then now() else null end
    where id=current_row.id;
end;
$$;
revoke all on function public.replace_submission_file(uuid,text,text) from public, anon;
grant execute on function public.replace_submission_file(uuid,text,text) to authenticated;

create policy internship_history_read on storage.objects for select to authenticated
using (bucket_id='internship-files' and exists (
  select 1 from public.submission_file_history h where h.file_path=storage.objects.name
));
create policy internship_history_preserve on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'internship-files' or not exists (
  select 1 from public.submission_file_history h where h.file_path=storage.objects.name
));
commit;
