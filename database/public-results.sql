-- Absolute Polling: public aggregate results without exposing individual votes.
-- This setup has already been applied to the production Supabase project.
-- Safe to re-run: creates/updates the aggregate table, policies, trigger and current totals.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.poll_public_results (
  poll_id uuid not null references public.polls(id) on delete cascade,
  option_id uuid not null,
  option_label text not null,
  display_order integer not null default 0,
  vote_count bigint not null default 0 check (vote_count >= 0),
  primary key (poll_id, option_id),
  constraint poll_public_results_option_fk
    foreign key (poll_id, option_id)
    references public.poll_options(poll_id, id)
    on delete cascade
);

alter table public.poll_public_results enable row level security;
revoke all on table public.poll_public_results from public, anon, authenticated;
grant select on table public.poll_public_results to anon, authenticated;

drop policy if exists "Public aggregate results for visible polls" on public.poll_public_results;
create policy "Public aggregate results for visible polls"
on public.poll_public_results
for select
to anon, authenticated
using (
  exists (
    select 1 from public.polls p
    where p.id = poll_public_results.poll_id
      and p.status in ('published', 'closed')
  )
);

drop policy if exists "Published polls are publicly readable" on public.polls;
drop policy if exists "Published and closed polls are publicly readable" on public.polls;
create policy "Published and closed polls are publicly readable"
on public.polls
for select
to anon, authenticated
using (status in ('published', 'closed'));

drop policy if exists "Options for published polls are publicly readable" on public.poll_options;
drop policy if exists "Options for published and closed polls are publicly readable" on public.poll_options;
create policy "Options for published and closed polls are publicly readable"
on public.poll_options
for select
to anon, authenticated
using (
  exists (
    select 1 from public.polls p
    where p.id = poll_options.poll_id
      and p.status in ('published', 'closed')
  )
);

create or replace function private.increment_poll_public_results()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.poll_public_results
    (poll_id, option_id, option_label, display_order, vote_count)
  select new.poll_id, o.id, o.label, o.display_order, 1
  from public.poll_options o
  where o.id = new.option_id
    and o.poll_id = new.poll_id
  on conflict (poll_id, option_id)
  do update set
    option_label = excluded.option_label,
    display_order = excluded.display_order,
    vote_count = public.poll_public_results.vote_count + 1;

  return new;
end;
$function$;

revoke all on function private.increment_poll_public_results() from public, anon, authenticated;

drop trigger if exists votes_update_public_aggregate on public.votes;
create trigger votes_update_public_aggregate
after insert on public.votes
for each row
execute function private.increment_poll_public_results();

insert into public.poll_public_results
  (poll_id, option_id, option_label, display_order, vote_count)
select p.id, o.id, o.label, o.display_order, count(v.id)::bigint
from public.polls p
join public.poll_options o on o.poll_id = p.id
left join public.votes v
  on v.poll_id = p.id and v.option_id = o.id
where p.status in ('published', 'closed')
group by p.id, o.id, o.label, o.display_order
on conflict (poll_id, option_id)
do update set
  option_label = excluded.option_label,
  display_order = excluded.display_order,
  vote_count = excluded.vote_count;

commit;
