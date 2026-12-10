-- Digital Vote Phase 1 core schema. Run once in Supabase SQL Editor.
create extension if not exists pgcrypto with schema extensions;

create table public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique, full_name text, student_id text, department text, year text,
  role text not null default 'student' check (role in ('student','admin')),
  id_verified boolean not null default true,  -- Phase 2 sets this via ID review
  created_at timestamptz not null default now());

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,email,full_name) values(new.id,lower(new.email),split_part(new.email,'@',1))
  on conflict do nothing; return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from profiles where id=auth.uid() and role='admin') $$;

create table public.elections(
  id bigint generated always as identity primary key,
  title text not null, description text,
  start_at timestamptz not null, end_at timestamptz not null,
  results_published boolean not null default false,
  created_by uuid references auth.users(id), created_at timestamptz not null default now(),
  check (end_at > start_at));
create table public.positions(
  id bigint generated always as identity primary key,
  election_id bigint not null references elections(id) on delete cascade,
  name text not null, unique(election_id,name));
create table public.candidates(
  id bigint generated always as identity primary key,
  election_id bigint not null references elections(id) on delete cascade,
  position_id bigint not null references positions(id) on delete cascade,
  name text not null, department text, year text, manifesto text, photo_url text,
  is_nota boolean not null default false);
create index on candidates(position_id);
create table public.eligible_voters(
  election_id bigint not null references elections(id) on delete cascade,
  email text not null, student_name text,
  primary key(election_id,email));
-- Who voted. Date only, no choice, no time (cannot be matched to ballots).
create table public.voter_status(
  election_id bigint not null references elections(id) on delete cascade,
  voter_id uuid not null references auth.users(id) on delete cascade,
  voted_on date not null default current_date,
  primary key(election_id,voter_id));
-- What was voted. NO voter column.
create table public.ballots(
  id bigint generated always as identity primary key,
  election_id bigint not null references elections(id) on delete cascade,
  position_id bigint not null references positions(id),
  candidate_id bigint not null references candidates(id),
  receipt text not null, prev_hash text not null, hash text not null unique);
create index on ballots(election_id,id);
create index on ballots(receipt);
create table public.audit_logs(
  id bigint generated always as identity primary key,
  actor uuid, action text not null, detail text, created_at timestamptz not null default now());
create table public.login_attempts(
  id bigint generated always as identity primary key,
  email text not null, success boolean not null, created_at timestamptz not null default now());
create index on login_attempts(email,created_at);

-- NOTA candidate for every position
create or replace function public.add_nota() returns trigger
language plpgsql security definer set search_path=public as $$
begin insert into candidates(election_id,position_id,name,is_nota)
  values(new.election_id,new.id,'None of the Above (NOTA)',true); return new; end $$;
create trigger positions_nota after insert on positions for each row execute function add_nota();

-- ===== Row Level Security =====
alter table profiles enable row level security;
alter table elections enable row level security;
alter table positions enable row level security;
alter table candidates enable row level security;
alter table eligible_voters enable row level security;
alter table voter_status enable row level security;
alter table ballots enable row level security;       -- no policy: nobody reads directly
alter table audit_logs enable row level security;
alter table login_attempts enable row level security;

create policy p_self on profiles for select using (id=auth.uid() or is_admin());
create policy p_self_upd on profiles for update using (id=auth.uid()) with check (id=auth.uid());
revoke update on profiles from authenticated, anon;
grant update(full_name,department,year,student_id) on profiles to authenticated;

create policy e_read on elections for select to authenticated using (true);
create policy e_admin on elections for all using (is_admin()) with check (is_admin());
create policy pos_read on positions for select to authenticated using (true);
create policy pos_admin on positions for all using (is_admin()) with check (is_admin());
create policy c_read on candidates for select to authenticated using (true);
create policy c_admin on candidates for all using (is_admin()) with check (is_admin());
create policy ev_admin on eligible_voters for all using (is_admin()) with check (is_admin());
create policy vs_own on voter_status for select using (voter_id=auth.uid() or is_admin());
create policy al_admin on audit_logs for select using (is_admin());
create policy la_admin on login_attempts for select using (is_admin());
revoke all on ballots from anon, authenticated;
revoke insert,update,delete on voter_status from anon, authenticated;
revoke insert,update,delete on audit_logs from anon, authenticated;

-- ===== Functions =====
create or replace function public.audit(p_action text,p_detail text) returns void
language sql security definer set search_path=public as $$
  insert into audit_logs(actor,action,detail) values(auth.uid(),p_action,p_detail) $$;
revoke execute on function public.audit(text,text) from public, anon, authenticated;

create or replace function public.cast_vote(p_election bigint,p_choices jsonb) returns text
language plpgsql security definer set search_path=public,extensions as $$
declare uid uuid:=auth.uid(); em text; el elections; pos record; cid bigint;
        rcpt text; prev text; h text;
begin
  if uid is null then raise exception 'Not logged in'; end if;
  select email into em from profiles where id=uid and id_verified;
  if em is null then raise exception 'Account not verified'; end if;
  select * into el from elections where id=p_election;
  if not found then raise exception 'Election not found'; end if;
  if now()<el.start_at or now()>el.end_at then raise exception 'Voting is not open'; end if;
  if not exists(select 1 from eligible_voters where election_id=p_election and lower(email)=em)
    then raise exception 'You are not eligible for this election'; end if;
  begin
    insert into voter_status(election_id,voter_id) values(p_election,uid);
  exception when unique_violation then raise exception 'You have already voted'; end;
  perform pg_advisory_xact_lock(p_election);
  rcpt:=upper(encode(extensions.gen_random_bytes(8),'hex'));
  select coalesce((select hash from ballots where election_id=p_election order by id desc limit 1),'GENESIS') into prev;
  for pos in select id from positions where election_id=p_election order by id loop
    cid:=(p_choices->>pos.id::text)::bigint;
    if cid is null then raise exception 'Missing choice for a position'; end if;
    if not exists(select 1 from candidates where id=cid and position_id=pos.id) then
      raise exception 'Invalid candidate'; end if;
    h:=encode(extensions.digest(prev||p_election||'|'||pos.id||'|'||cid||'|'||rcpt,'sha256'),'hex');
    insert into ballots(election_id,position_id,candidate_id,receipt,prev_hash,hash)
      values(p_election,pos.id,cid,rcpt,prev,h);
    prev:=h;
  end loop;
  -- actor deliberately NULL: logging the voter here would let ballot order be matched to identities
  insert into audit_logs(actor,action,detail) values(null,'VOTE_CAST','A vote was cast in election '||p_election);
  return rcpt;
end $$;

create or replace function public.verify_receipt(p_election bigint,p_receipt text)
returns table(position_name text,candidate_name text,hash text)
language sql security definer set search_path=public as $$
  select p.name,c.name,b.hash from ballots b join positions p on p.id=b.position_id
  join candidates c on c.id=b.candidate_id
  where b.election_id=p_election and b.receipt=upper(trim(p_receipt)) and auth.uid() is not null order by b.id $$;

create or replace function public.verify_chain(p_election bigint) returns boolean
language plpgsql security definer set search_path=public,extensions as $$
declare r record; prev text:='GENESIS'; begin
  if not is_admin() then raise exception 'Admin only'; end if;
  for r in select * from ballots where election_id=p_election order by id loop
    if r.prev_hash<>prev or r.hash<>encode(extensions.digest(
       prev||p_election||'|'||r.position_id||'|'||r.candidate_id||'|'||r.receipt,'sha256'),'hex')
    then return false; end if; prev:=r.hash; end loop;
  return true; end $$;

create or replace function public.get_turnout(p_election bigint) returns json
language sql stable security definer set search_path=public as $$
  select json_build_object(
   'eligible',(select count(*) from eligible_voters where election_id=p_election),
   'voted',(select count(*) from voter_status where election_id=p_election)) $$;

create or replace function public.get_results(p_election bigint)
returns table(position_id bigint,position_name text,candidate_id bigint,candidate_name text,is_nota boolean,votes bigint)
language plpgsql security definer set search_path=public as $$
begin
  if not is_admin() and not exists(select 1 from elections where id=p_election
     and results_published and now()>end_at) then raise exception 'Results are not published'; end if;
  return query select p.id,p.name,c.id,c.name,c.is_nota,count(b.id)
    from positions p join candidates c on c.position_id=p.id
    left join ballots b on b.candidate_id=c.id
    where p.election_id=p_election group by p.id,p.name,c.id,c.name,c.is_nota order by p.id,count(b.id) desc;
end $$;

create or replace function public.set_results_published(p_election bigint,p_pub boolean) returns void
language plpgsql security definer set search_path=public as $$
begin if not is_admin() then raise exception 'Admin only'; end if;
  update elections set results_published=p_pub where id=p_election;
  perform audit('RESULTS_PUBLISH','election '||p_election||' published='||p_pub); end $$;

create or replace function public.log_login_attempt(p_email text,p_success boolean) returns boolean
language plpgsql security definer set search_path=public as $$
begin insert into login_attempts(email,success) values(lower(p_email),p_success);
  return (select count(*) from login_attempts where email=lower(p_email) and not success
          and created_at>now()-interval '15 minutes')>=5; end $$;

grant execute on function cast_vote(bigint,jsonb), verify_receipt(bigint,text), verify_chain(bigint),
  get_turnout(bigint), get_results(bigint), set_results_published(bigint,boolean), is_admin() to authenticated;
grant execute on function log_login_attempt(text,boolean) to anon, authenticated;
-- First admin (run manually after signing in once): update profiles set role='admin' where email='you@college.edu';
