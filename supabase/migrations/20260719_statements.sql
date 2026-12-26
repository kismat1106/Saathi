begin;
create table public.print_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  description text not null check(length(btrim(description)) between 1 and 100),
  amount_paisa integer not null check(amount_paisa > 0),
  recorded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.print_expenses enable row level security;
revoke all on public.print_expenses from public,anon,authenticated;
grant select,insert(spent_on,description,amount_paisa) on public.print_expenses to authenticated;
create policy expense_admin on public.print_expenses to authenticated
 using(public.is_admin()) with check(public.is_admin());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('school-payments','school-payments',false,2097152,array['image/png']);
create policy qr_read on storage.objects for select to authenticated
 using(bucket_id='school-payments' and name='esewa.png');
create policy qr_add on storage.objects for insert to authenticated
 with check(bucket_id='school-payments' and name='esewa.png' and public.is_admin());
create policy qr_replace on storage.objects for update to authenticated
 using(bucket_id='school-payments' and name='esewa.png' and public.is_admin())
 with check(bucket_id='school-payments' and name='esewa.png' and public.is_admin());
commit;
