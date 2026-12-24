begin;

alter table public.notices add column chat_group_id uuid references public.groups on delete set null;
alter table public.notices add column gmail_message_id text unique
 check (gmail_message_id ~ '^[a-f0-9]{1,64}$');
alter table public.messages add column notice_id uuid references public.notices on delete set null;
grant select(gmail_message_id) on public.notices to service_role;
revoke insert, update on public.notices from authenticated;
grant insert(title,body,category,section,pinned,subject_id,teacher_id,track,pdf_path,source,status),
 update(title,body,category,section,pinned,subject_id,teacher_id,track,pdf_path,status,chat_group_id)
 on public.notices to authenticated;
alter table public.print_requests add column pages_per_copy integer check (pages_per_copy between 1 and 10000);
alter table public.print_requests add column price_npr integer generated always as
 (((pages_per_copy * copies + 2) / 3) * 10) stored;
grant insert(pages_per_copy) on public.print_requests to authenticated;

create function public.post_approved_notice() returns trigger
language plpgsql security definer set search_path = '' as $$
declare group_section text;
begin
 if old.status = 'pending_review' and new.status = 'published' and new.chat_group_id is not null then
  if not public.is_admin() then raise exception 'Admin approval required'; end if;
  select section into group_section from public.groups where id = new.chat_group_id for share;
  if not found or (new.section is not null and new.section is distinct from group_section) then
   raise exception 'Choose a chat restricted to the notice section';
  end if;
  -- Keep the reviewed text and attachments under Notices access controls.
  insert into public.messages (group_id, sender_id, body, notice_id)
  values (new.chat_group_id, auth.uid(), 'Approved notice', new.id);
 end if;
 return new;
end $$;
revoke execute on function public.post_approved_notice() from public, anon, authenticated;
create trigger post_approved_notice after update on public.notices
 for each row execute function public.post_approved_notice();

commit;
