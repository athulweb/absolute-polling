-- Absolute Polling: admin analytics, visitor activity, and vote country metadata.
-- Existing votes are preserved; historical country values remain NULL.

create schema if not exists private;

create table if not exists private.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.admin_users enable row level security;

create table if not exists private.site_activity (
  session_id uuid primary key,
  user_id uuid references auth.users(id) on delete set null,
  country_code text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create index if not exists site_activity_last_seen_idx on private.site_activity(last_seen desc);
create index if not exists site_activity_country_idx on private.site_activity(country_code);
alter table private.site_activity enable row level security;

alter table public.votes add column if not exists country_code text;
create index if not exists votes_country_code_idx on public.votes(country_code);

create or replace function public.track_site_activity(p_session_id uuid, p_country_code text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_country text := upper(left(coalesce(p_country_code, ''), 2));
begin
  if p_session_id is null then raise exception 'Session identifier required' using errcode = '22023'; end if;
  if v_country !~ '^[A-Z]{2}$' then v_country := null; end if;
  insert into private.site_activity(session_id,user_id,country_code,first_seen,last_seen)
  values(p_session_id,auth.uid(),v_country,now(),now())
  on conflict(session_id) do update set
    user_id=coalesce(excluded.user_id,private.site_activity.user_id),
    country_code=coalesce(excluded.country_code,private.site_activity.country_code),
    last_seen=now();
end; $$;
revoke all on function public.track_site_activity(uuid,text) from public;
grant execute on function public.track_site_activity(uuid,text) to anon,authenticated;

drop function if exists public.submit_vote(uuid,uuid);
create function public.submit_vote(p_poll_id uuid,p_option_id uuid,p_country_code text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_poll public.polls%rowtype;
  v_now timestamptz := now();
  v_is_anonymous boolean := coalesce((auth.jwt()->>'is_anonymous')::boolean,false);
  v_vote_weight smallint;
  v_country text := upper(left(coalesce(p_country_code,''),2));
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if v_country !~ '^[A-Z]{2}$' then v_country := null; end if;
  v_vote_weight := case when v_is_anonymous then 1 else 2 end;
  select * into v_poll from public.polls where id=p_poll_id for share;
  if not found then raise exception 'Poll not found' using errcode = 'P0002'; end if;
  if v_poll.status <> 'published' then raise exception 'This poll is not open for voting' using errcode = '55000'; end if;
  if (v_poll.starts_at is not null and v_now < v_poll.starts_at) or (v_poll.ends_at is not null and v_now >= v_poll.ends_at) then
    raise exception 'Voting is not open at this time' using errcode = '55000';
  end if;
  if not exists(select 1 from public.poll_options where id=p_option_id and poll_id=p_poll_id) then
    raise exception 'Invalid option for this poll' using errcode = '22023';
  end if;
  insert into public.votes(poll_id,option_id,user_id,vote_weight,country_code)
  values(p_poll_id,p_option_id,v_user_id,v_vote_weight,v_country);
  return jsonb_build_object('success',true,'message','Vote recorded','vote_weight',v_vote_weight);
exception when unique_violation then
  raise exception 'You have already voted in this poll' using errcode = '23505';
end; $$;
revoke all on function public.submit_vote(uuid,uuid,text) from public;
grant execute on function public.submit_vote(uuid,uuid,text) to authenticated;

create or replace function public.get_admin_dashboard_stats()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  if auth.uid() is null or not exists(select 1 from private.admin_users a where a.user_id=auth.uid()) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'generated_at',now(),
    'overview',jsonb_build_object(
      'total_votes',(select count(*) from public.votes),
      'weighted_votes',coalesce((select sum(vote_weight) from public.votes),0),
      'guest_votes',(select count(*) from public.votes where vote_weight=1),
      'logged_votes',(select count(*) from public.votes where vote_weight=2),
      'total_polls',(select count(*) from public.polls),
      'active_polls',(select count(*) from public.polls where status='published'),
      'closed_polls',(select count(*) from public.polls where status='closed'),
      'total_accounts',(select count(*) from auth.users where coalesce(is_anonymous,false)=false),
      'guest_accounts',(select count(*) from auth.users where coalesce(is_anonymous,false)=true),
      'active_users_5m',(select count(*) from private.site_activity where last_seen>=now()-interval '5 minutes'),
      'active_users_24h',(select count(*) from private.site_activity where last_seen>=now()-interval '24 hours'),
      'active_users_7d',(select count(*) from private.site_activity where last_seen>=now()-interval '7 days'),
      'countries',(select count(distinct country_code) from private.site_activity where country_code is not null)
    ),
    'vote_countries',coalesce((select jsonb_agg(jsonb_build_object('country_code',country_code,'votes',vote_rows,'weighted_votes',weighted_votes) order by vote_rows desc)
      from (select country_code,count(*) vote_rows,sum(vote_weight) weighted_votes from public.votes where country_code is not null group by country_code)c),'[]'::jsonb),
    'visitor_countries',coalesce((select jsonb_agg(jsonb_build_object('country_code',country_code,'visitors',visitors) order by visitors desc)
      from (select country_code,count(distinct session_id) visitors from private.site_activity where country_code is not null group by country_code)c),'[]'::jsonb),
    'daily_votes',coalesce((select jsonb_agg(jsonb_build_object('day',day,'votes',votes,'weighted_votes',weighted_votes) order by day)
      from (select date_trunc('day',created_at)::date day,count(*) votes,sum(vote_weight) weighted_votes from public.votes where created_at>=now()-interval '30 days' group by date_trunc('day',created_at)::date)d),'[]'::jsonb),
    'polls',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'title',p.title,'slug',p.slug,'status',p.status,'created_at',p.created_at,'ends_at',p.ends_at,'total_votes',coalesce(v.raw_votes,0),'weighted_votes',coalesce(v.weighted_votes,0)) order by p.created_at desc)
      from public.polls p left join (select poll_id,count(*) raw_votes,sum(vote_weight) weighted_votes from public.votes group by poll_id)v on v.poll_id=p.id),'[]'::jsonb),
    'recent_votes',coalesce((select jsonb_agg(jsonb_build_object('created_at',v.created_at,'poll_title',p.title,'option_label',o.label,'vote_type',case when v.vote_weight=1 then 'Guest' else 'Logged in' end,'country_code',v.country_code) order by v.created_at desc)
      from (select * from public.votes order by created_at desc limit 12)v join public.polls p on p.id=v.poll_id join public.poll_options o on o.id=v.option_id),'[]'::jsonb)
  ) into result;
  return result;
end; $$;
revoke all on function public.get_admin_dashboard_stats() from public,anon;
grant execute on function public.get_admin_dashboard_stats() to authenticated;
