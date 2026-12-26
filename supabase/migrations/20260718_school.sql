begin;
create table public.school_posts (
 id uuid primary key default gen_random_uuid(),
 board text not null check (board in ('SAS EVENTS','VISTAS')),
 title text not null check(length(btrim(title)) between 1 and 150),
 body text not null check(length(btrim(body)) between 1 and 6000),
 created_at timestamptz not null default now()
);
create table public.interests (
 post_id uuid references public.school_posts on delete cascade,
 user_id uuid default auth.uid() references public.profiles on delete cascade,
 primary key(post_id,user_id)
);
alter table public.print_requests add column payment_method text
 check(payment_method in ('Cash','eSewa'));
grant insert(payment_method) on public.print_requests to authenticated;
create table public.receipts (
 request_id uuid primary key references public.print_requests on delete cascade,
 confirmed_at timestamptz not null default now()
);
alter table public.school_posts enable row level security;
alter table public.interests enable row level security;
alter table public.receipts enable row level security;
revoke all on public.school_posts,public.interests,public.receipts from public,anon,authenticated;
grant select on public.school_posts,public.interests,public.receipts to authenticated;
grant insert(board,title,body),update(title,body),delete on public.school_posts to authenticated;
grant insert(post_id),delete on public.interests to authenticated;
grant insert(request_id) on public.receipts to authenticated;

create policy school_read on public.school_posts for select to authenticated using(true);
create policy school_manage on public.school_posts to authenticated
 using(public.is_admin()) with check(public.is_admin());
create policy interest_read on public.interests for select to authenticated
 using(user_id=auth.uid() or public.is_admin());
create policy interest_join on public.interests for insert to authenticated with check(user_id=auth.uid());
create policy interest_leave on public.interests for delete to authenticated using(user_id=auth.uid());
create policy receipt_read on public.receipts for select to authenticated using(
 exists(select from public.print_requests p where p.id=request_id));
create policy receipt_confirm on public.receipts for insert to authenticated with check(
 public.is_admin() and exists(select from public.print_requests p where p.id=request_id
 and p.payment_method is not null and p.status <> 'Rejected'));
alter publication supabase_realtime add table public.school_posts,public.interests,public.receipts;
commit;
