-- Absolute Polling: private aggregate visitor analytics.
-- Only the server-side Cloudflare Pages Functions use the Supabase secret key.
create table if not exists public.site_visitor_daily (
  visitor_hash text not null,
  visited_on date not null default (now() at time zone 'utc')::date,
  country_code text not null default 'XX',
  country_name text not null default 'Unknown',
  region text not null default 'Unknown',
  created_at timestamptz not null default now(),
  constraint site_visitor_daily_pkey primary key (visitor_hash, visited_on)
);

alter table public.site_visitor_daily enable row level security;
revoke all on public.site_visitor_daily from anon, authenticated;
grant select, insert on public.site_visitor_daily to service_role;

drop policy if exists "Service role manages visitor analytics" on public.site_visitor_daily;
create policy "Service role manages visitor analytics"
on public.site_visitor_daily
for all to service_role
using (true) with check (true);

create index if not exists site_visitor_daily_country_idx on public.site_visitor_daily(country_code, country_name);
create index if not exists site_visitor_daily_region_idx on public.site_visitor_daily(country_code, region);
create index if not exists site_visitor_daily_date_idx on public.site_visitor_daily(visited_on desc);

create or replace function public.admin_analytics_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'registered_users', (select count(*) from auth.users),
    'unique_visitors', (select count(distinct visitor_hash) from public.site_visitor_daily),
    'visits_today', (select count(*) from public.site_visitor_daily where visited_on = (now() at time zone 'utc')::date),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('country_code', country_code, 'country', country_name, 'visitors', visitors) order by visitors desc, country_name)
      from (
        select country_code, country_name, count(distinct visitor_hash) as visitors
        from public.site_visitor_daily
        group by country_code, country_name
        order by visitors desc, country_name limit 20
      ) c
    ), '[]'::jsonb),
    'states', coalesce((
      select jsonb_agg(jsonb_build_object('country_code', country_code, 'country', country_name, 'state', region, 'visitors', visitors) order by visitors desc, country_name, region)
      from (
        select country_code, country_name, region, count(distinct visitor_hash) as visitors
        from public.site_visitor_daily
        where region <> 'Unknown'
        group by country_code, country_name, region
        order by visitors desc, country_name, region limit 50
      ) s
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('date', day, 'visitors', visitors) order by day)
      from (
        select visited_on as day, count(*) as visitors
        from public.site_visitor_daily
        where visited_on >= (now() at time zone 'utc')::date - 29
        group by visited_on order by visited_on
      ) d
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.admin_analytics_stats() from public, anon, authenticated;
grant execute on function public.admin_analytics_stats() to service_role;
