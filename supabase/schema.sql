begin;
create table public.sections (
 name text primary key check(name = btrim(name) and length(name) between 1 and 32 and lower(name) <> 'all')
);
insert into public.sections values ('ASB');

create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 full_name text not null check(length(btrim(full_name)) between 1 and 80),
 email text not null,
 section text not null default 'ASB' references public.sections,
 role text not null default 'student' check(role in ('admin','student'))
);
create function public.handle_new_user() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
 insert into public.profiles(id,full_name,email,section)
 values(new.id,btrim(new.raw_user_meta_data->>'full_name'),new.email,
 coalesce(new.raw_user_meta_data->>'section','ASB'));
 return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.handle_new_user();

create function public.is_admin() returns boolean language sql stable security definer
set search_path = '' as $$
 select exists(select from public.profiles where id=auth.uid() and role='admin')
$$;

create table public.groups (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(btrim(name)) between 1 and 50),
 section text references public.sections,
 created_at timestamptz not null default now()
);
insert into public.groups(name) values ('General'),('Maths'),('Physics'),('CS'),('Chemistry');

create table public.messages (
 id uuid primary key default gen_random_uuid(),
 group_id uuid not null references public.groups on delete cascade,
 sender_id uuid not null default auth.uid() references public.profiles on delete cascade,
 sender_name text not null,
 body text not null check(length(btrim(body)) between 1 and 3000),
 created_at timestamptz not null default now()
);
create index chat_history on public.messages(group_id,created_at desc);
create function public.set_sender() returns trigger language plpgsql set search_path='' as $$
begin
 select full_name into new.sender_name from public.profiles where id=auth.uid();
 return new;
end $$;
create trigger stamp_sender before insert on public.messages for each row execute function public.set_sender();

create table public.notices (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 150),
 body text not null check(length(btrim(body)) between 1 and 6000),
 category text not null check(category in ('Academic','Exam','Event','General')),
 section text references public.sections,
 pinned boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.print_requests (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.profiles,
 file_path text unique,
 cleaned_at timestamptz,
 link text check(link ~ '^https://[^/[:space:]]+' and length(link)<=2048),
 copies int not null check(copies between 1 and 100),
 color_mode text not null check(color_mode in ('B&W','Color')),
 sides text not null check(sides in ('Single-sided','Double-sided')),
 page_size text not null default 'A4' check(page_size in ('A4','A3','Letter')),
 notes text check(length(notes)<=1000),
 status text not null default 'Pending' check(status in ('Pending','Printing','Printed','Picked Up','Rejected')),
 created_at timestamptz not null default now(),
 check(num_nonnulls(file_path,link)=1),
 check(file_path is null or (split_part(file_path,'/',1)=user_id::text and file_path ~ '^[^/]+/[a-f0-9-]+[.](pdf|png|jpg)$'))
);
create index student_jobs on public.print_requests(user_id,created_at desc);

alter table public.sections enable row level security;
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.messages enable row level security;
alter table public.notices enable row level security;
alter table public.print_requests enable row level security;
revoke all on public.sections,public.profiles,public.groups,public.messages,public.notices,public.print_requests from public,anon,authenticated;
revoke execute on function public.handle_new_user(),public.set_sender(),public.is_admin() from public,anon;
grant execute on function public.is_admin() to authenticated;
grant select on public.sections to anon,authenticated;
grant insert on public.sections to authenticated;
grant select on public.profiles,public.groups,public.messages,public.notices,public.print_requests to authenticated;
grant update(role) on public.profiles to authenticated;
grant insert,update,delete on public.groups,public.notices to authenticated;
grant insert(group_id,body),delete on public.messages to authenticated;
grant insert(file_path,link,copies,color_mode,sides,page_size,notes),update(status) on public.print_requests to authenticated;

create policy section_list on public.sections for select to anon,authenticated using(true);
create policy add_section on public.sections for insert to authenticated with check(public.is_admin());
create policy profile_read on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
create policy manage_roles on public.profiles for update to authenticated
 using(public.is_admin() and id<>auth.uid()) with check(public.is_admin() and id<>auth.uid());

create policy group_read on public.groups for select to authenticated using(
 section is null or section=(select p.section from public.profiles p where p.id=auth.uid()));
create policy group_admin on public.groups to authenticated using(public.is_admin()) with check(public.is_admin());
create policy notice_read on public.notices for select to authenticated using(
 section is null or section=(select p.section from public.profiles p where p.id=auth.uid()));
create policy notice_admin on public.notices to authenticated using(public.is_admin()) with check(public.is_admin());
create policy chat_read on public.messages for select to authenticated using(exists(select from public.groups g where g.id=group_id));
create policy chat_send on public.messages for insert to authenticated with check(
 sender_id=auth.uid() and exists(select from public.groups g where g.id=group_id));
create policy chat_delete on public.messages for delete to authenticated using(public.is_admin());

create policy job_read on public.print_requests for select to authenticated using(user_id=auth.uid() or public.is_admin());
create policy job_update on public.print_requests for update to authenticated using(public.is_admin()) with check(public.is_admin());
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('print-files','print-files',false,10485760,array['application/pdf','image/png','image/jpeg']);
-- Supabase enables RLS on storage.objects by default.
create policy print_upload on storage.objects for insert to authenticated with check(
 bucket_id='print-files' and split_part(name,'/',1)=auth.uid()::text
 and name ~ '^[^/]+/[a-f0-9-]+[.](pdf|png|jpg)$'
 and not exists(select from public.print_requests where file_path=name));
create policy print_read on storage.objects for select to authenticated using(
 bucket_id='print-files' and (split_part(name,'/',1)=auth.uid()::text or public.is_admin()));
create policy print_cleanup on storage.objects for delete to authenticated using(
 bucket_id='print-files' and public.is_admin() and not exists(
 select from public.print_requests where file_path=name and status not in ('Picked Up','Rejected')));
create policy job_submit on public.print_requests for insert to authenticated with check(
 user_id=auth.uid() and status='Pending' and (file_path is null or exists(
 select from storage.objects o where o.bucket_id='print-files' and o.name=file_path)));
alter publication supabase_realtime add table public.messages,public.notices,public.print_requests,public.groups,public.sections;
create function public.mark_cleaned(job_id uuid) returns void language plpgsql
security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Admin required'; end if;
 update public.print_requests j set cleaned_at=now()
 where id=job_id and file_path is not null and status in ('Picked Up','Rejected')
 and not exists(select from storage.objects o where o.bucket_id='print-files' and o.name=j.file_path);
 if not found then raise exception 'Check file removal and job status'; end if;
end $$;
revoke execute on function public.mark_cleaned(uuid) from public,anon;
grant execute on function public.mark_cleaned(uuid) to authenticated;
-- SAATHI ACADEMICS UPGRADE (existing v1 projects start here, include COMMIT)
-- For v1 only, start a transaction with BEGIN before running this block.
create table public.subjects (
 id uuid primary key default gen_random_uuid(),
 name text unique not null check(length(btrim(name)) between 1 and 60),
 physics boolean not null default false
);
create table public.teachers (
 id uuid primary key default gen_random_uuid(),
 subject_id uuid not null references public.subjects,
 name text not null check(length(btrim(name)) between 1 and 80),
 unique(subject_id,name), unique(subject_id,id)
);
insert into public.subjects(name,physics) values ('Physics',true),('Chemistry',false),
 ('Mathematics',false),('Computer Science',false),('EGP',false);
insert into public.teachers(subject_id,name)
 select s.id, t.teacher from public.subjects s join (values
 ('Physics','Shreeram'),('Physics','Balram'),('Physics','Basudev'),
 ('Chemistry','Chiranjibi'),('Chemistry','Saroj'),('Chemistry','Deepa'),
 ('Mathematics','Rakes'),('Mathematics','Arjun'),('Mathematics','Lalit'),
 ('Computer Science','Dependra'),('EGP','Manoj')) t(subject,teacher) on s.name=t.subject;

update public.groups set name=case name when 'Maths' then 'Mathematics'
 when 'CS' then 'Computer Science' when 'Physics' then 'Physics - Theory' end
 where section is null and name in ('Maths','CS','Physics');
insert into public.groups(name)
 select title from (values ('General'),('Physics - Theory'),('Physics - Practical'),
 ('Chemistry'),('Mathematics'),('Computer Science'),('EGP')) g(title)
 where not exists(select from public.groups where section is null and name=g.title);

create table public.assignments (
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(btrim(title)) between 1 and 150),
 body text not null check(length(btrim(body)) between 1 and 6000),
 due_date date not null,
 subject_id uuid not null references public.subjects,
 teacher_id uuid not null,
 foreign key(subject_id,teacher_id) references public.teachers(subject_id,id),
 track text check(track in ('Theory','Practical')),
 section text references public.sections,
 pdf_path text check(pdf_path ~ '^[a-f0-9-]+[.]pdf$'),
 created_at timestamptz not null default now()
);
alter table public.notices
 add column subject_id uuid references public.subjects,
 add column teacher_id uuid,
 add foreign key(subject_id,teacher_id) references public.teachers(subject_id,id),
 add check(teacher_id is null or subject_id is not null),
 add column track text check(track in ('Theory','Practical')),
 add column pdf_path text check(pdf_path ~ '^[a-f0-9-]+[.]pdf$'),
 add column source text not null default 'Notice' check(source in ('Notice','Forwarded email','Webhook')),
 add column status text not null default 'published' check(status in ('pending_review','published','rejected'));
alter table public.notices alter column status set default 'pending_review';

create function public.check_material() returns trigger language plpgsql set search_path='' as $$
declare is_physics boolean;
begin
 if tg_table_name='notices' and tg_op='INSERT' then new.status:='pending_review'; end if;
 if new.subject_id is not null then
  select physics into is_physics from public.subjects where id=new.subject_id;
 end if;
 if (new.track is not null and not coalesce(is_physics,false))
 or (tg_table_name='assignments' and is_physics and new.track is null)
 then raise exception 'Choose Theory or Practical only for Physics'; end if;
 return new;
end $$;
create trigger validate_assignment before insert or update on public.assignments
 for each row execute function public.check_material();
create trigger validate_notice before insert or update on public.notices
 for each row execute function public.check_material();

alter table public.subjects enable row level security;
alter table public.teachers enable row level security;
alter table public.assignments enable row level security;
revoke all on public.subjects,public.teachers,public.assignments from public,anon,authenticated;
grant select,insert,update,delete on public.subjects,public.teachers,public.assignments to authenticated;
create policy subject_read on public.subjects for select to authenticated using(true);
create policy teacher_read on public.teachers for select to authenticated using(true);
create policy subject_manage on public.subjects to authenticated using(public.is_admin()) with check(public.is_admin());
create policy teacher_manage on public.teachers to authenticated using(public.is_admin()) with check(public.is_admin());
create policy assignments_read on public.assignments for select to authenticated using(
 section is null or section=(select p.section from public.profiles p where p.id=auth.uid()));
create policy assignments_manage on public.assignments to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy notice_read on public.notices;
create policy notice_read on public.notices for select to authenticated using(
 status='published' and (section is null or section=(select p.section from public.profiles p where p.id=auth.uid())));
create policy notice_submit on public.notices for insert to authenticated with check(
 status='pending_review' and not pinned and source <> 'Webhook' and pdf_path is null
 and (section is null or section=(select p.section from public.profiles p where p.id=auth.uid())));
grant insert on public.notices to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('assignments','assignments',false,10485760,array['application/pdf']);
create policy material_upload on storage.objects for insert to authenticated with check(
 bucket_id='assignments' and public.is_admin() and name ~ '^[a-f0-9-]+[.]pdf$');
create policy material_read on storage.objects for select to authenticated using(
 bucket_id='assignments' and (public.is_admin()
 or exists(select from public.assignments a where a.pdf_path=storage.objects.name)
 or exists(select from public.notices n where n.pdf_path=storage.objects.name and n.status='published')));

-- Preserve the original PDF for queued jobs even if a teacher replaces the attachment.
alter table public.print_requests drop constraint print_requests_check,
 add column material_path text, add column material_title text,
 add check(num_nonnulls(file_path,link,material_path)=1);
grant insert(material_path) on public.print_requests to authenticated;
create function public.resolve_material() returns trigger language plpgsql set search_path='' as $$
begin
 if new.material_path is not null then
  select title into new.material_title from (
    select title from public.assignments where pdf_path=new.material_path
    union all select title from public.notices where pdf_path=new.material_path and status='published'
  ) visible limit 1;
  if not found then raise exception 'Attachment unavailable'; end if;
 end if;
 return new;
end $$;
create trigger link_material before insert on public.print_requests for each row execute function public.resolve_material();
alter publication supabase_realtime add table public.assignments,public.subjects,public.teachers;
commit;
