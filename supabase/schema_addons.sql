-- Digital Vote Phase 1 add-ons. Run AFTER schema.sql.
alter table elections add column if not exists nomination_start timestamptz,
  add column if not exists nomination_end timestamptz, add column if not exists campaign_start timestamptz;
alter table eligible_voters add column if not exists department text,
  add column if not exists year text, add column if not exists student_id text;

-- Public (not logged in) read access for the landing page and published results
create policy e_anon on elections for select to anon using (true);
create policy pos_anon on positions for select to anon using (true);
create policy c_anon on candidates for select to anon using (true);
grant execute on function get_turnout(bigint), get_results(bigint) to anon;

-- ===== Nominations =====
create table public.nominations(
  id bigint generated always as identity primary key,
  election_id bigint not null references elections(id) on delete cascade,
  position_id bigint not null references positions(id) on delete cascade,
  nominee uuid not null references auth.users(id) on delete cascade,
  manifesto text, status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text, reviewed_by uuid, created_at timestamptz not null default now(),
  unique(election_id,position_id,nominee));
alter table nominations enable row level security;
create policy n_read on nominations for select using (nominee=auth.uid() or is_admin());
revoke insert,update,delete on nominations from anon, authenticated;

create or replace function public.submit_nomination(p_election bigint,p_position bigint,p_manifesto text) returns bigint
language plpgsql security definer set search_path=public as $$
declare el elections; em text; nid bigint; begin
  if auth.uid() is null then raise exception 'Not logged in'; end if;
  select * into el from elections where id=p_election;
  if not found then raise exception 'Election not found'; end if;
  if el.nomination_start is null or now()<el.nomination_start or now()>el.nomination_end
    then raise exception 'Nominations are not open for this election'; end if;
  select email into em from profiles where id=auth.uid();
  if not exists(select 1 from eligible_voters where election_id=p_election and lower(email)=em)
    then raise exception 'You are not eligible for this election'; end if;
  if not exists(select 1 from positions where id=p_position and election_id=p_election)
    then raise exception 'Invalid position'; end if;
  if length(coalesce(p_manifesto,''))<20 then raise exception 'Manifesto must be at least 20 characters'; end if;
  insert into nominations(election_id,position_id,nominee,manifesto) values(p_election,p_position,auth.uid(),left(p_manifesto,2000))
    returning id into nid;
  return nid;
exception when unique_violation then raise exception 'You already nominated yourself for this position'; end $$;

create or replace function public.review_nomination(p_id bigint,p_approve boolean,p_note text) returns void
language plpgsql security definer set search_path=public as $$
declare n nominations; pr profiles; begin
  if not is_admin() then raise exception 'Admin only'; end if;
  select * into n from nominations where id=p_id for update;
  if not found or n.status<>'pending' then raise exception 'Nomination not pending'; end if;
  if p_approve then
    select * into pr from profiles where id=n.nominee;
    insert into candidates(election_id,position_id,name,department,year,manifesto)
      values(n.election_id,n.position_id,coalesce(pr.full_name,pr.email),pr.department,pr.year,n.manifesto);
  end if;
  update nominations set status=case when p_approve then 'approved' else 'rejected' end,
    admin_note=p_note, reviewed_by=auth.uid() where id=p_id;
  perform audit(case when p_approve then 'NOMINATION_APPROVED' else 'NOMINATION_REJECTED' end,'nomination '||p_id);
end $$;

create or replace function public.get_nominations() returns table(id bigint,election_title text,position_name text,
  nominee_name text,email text,manifesto text,status text,admin_note text,created_at timestamptz)
language sql security definer set search_path=public as $$
  select n.id,e.title,p.name,pr.full_name,pr.email,n.manifesto,n.status,n.admin_note,n.created_at
  from nominations n join elections e on e.id=n.election_id join positions p on p.id=n.position_id
  join profiles pr on pr.id=n.nominee where is_admin() order by (n.status='pending') desc,n.created_at desc $$;

create or replace function public.my_nominations() returns table(id bigint,election_title text,position_name text,status text,admin_note text)
language sql security definer set search_path=public as $$
  select n.id,e.title,p.name,n.status,n.admin_note from nominations n join elections e on e.id=n.election_id
  join positions p on p.id=n.position_id where n.nominee=auth.uid() order by n.created_at desc $$;

-- ===== Voter import and student management =====
create or replace function public.import_voters(p_election bigint,p_rows jsonb) returns int
language plpgsql security definer set search_path=public as $$
declare r jsonb; c int:=0; em text; begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>20000 then raise exception 'Invalid data'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    em:=lower(trim(r->>'email'));
    if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then continue; end if;
    insert into eligible_voters(election_id,email,student_name,department,year,student_id)
      values(p_election,em,r->>'name',r->>'department',r->>'year',r->>'student_id')
    on conflict(election_id,email) do update set student_name=excluded.student_name,
      department=excluded.department,year=excluded.year,student_id=excluded.student_id;
    c:=c+1;
  end loop;
  perform audit('VOTERS_IMPORTED',c||' voters imported into election '||p_election);
  return c; end $$;

create or replace function public.remove_voter(p_election bigint,p_email text) returns void
language plpgsql security definer set search_path=public as $$
begin if not is_admin() then raise exception 'Admin only'; end if;
  if exists(select 1 from voter_status vs join profiles p on p.id=vs.voter_id
            where vs.election_id=p_election and p.email=lower(p_email)) then
    raise exception 'Cannot remove a voter who has already voted'; end if;
  delete from eligible_voters where election_id=p_election and lower(email)=lower(p_email);
  perform audit('VOTER_REMOVED',p_email||' from election '||p_election); end $$;

-- Shows WHO voted (yes/no) but never what. Ballots stay unlinked.
create or replace function public.get_student_overview(p_election bigint)
returns table(email text,student_name text,student_id text,department text,year text,voted boolean)
language sql security definer set search_path=public as $$
  select ev.email,coalesce(p.full_name,ev.student_name),coalesce(ev.student_id,p.student_id),
    coalesce(ev.department,p.department),coalesce(ev.year,p.year),
    (vs.voter_id is not null)
  from eligible_voters ev left join profiles p on p.email=lower(ev.email)
  left join voter_status vs on vs.voter_id=p.id and vs.election_id=ev.election_id
  where ev.election_id=p_election and is_admin() order by ev.email $$;

-- ===== Security and audit reports =====
create or replace function public.get_suspicious_logins() returns table(email text,failures_24h bigint,failures_15m bigint,last_attempt timestamptz,locked boolean)
language sql security definer set search_path=public as $$
  select l.email,count(*) filter(where not success and created_at>now()-interval '24 hours'),
    count(*) filter(where not success and created_at>now()-interval '15 minutes'),max(created_at),
    count(*) filter(where not success and created_at>now()-interval '15 minutes')>=5
  from login_attempts l where is_admin() group by l.email
  having count(*) filter(where not success and created_at>now()-interval '24 hours')>=3
  order by 3 desc,4 desc $$;

create or replace function public.get_audit_logs(p_limit int default 200)
returns table(created_at timestamptz,actor_email text,action text,detail text)
language sql security definer set search_path=public as $$
  select a.created_at,p.email,a.action,a.detail from audit_logs a left join profiles p on p.id=a.actor
  where is_admin() order by a.id desc limit least(p_limit,1000) $$;

create or replace function public.verify_chain_detail(p_election bigint) returns table(ok boolean,ballot_count bigint,first_bad bigint)
language plpgsql security definer set search_path=public,extensions as $$
declare r record; prev text:='GENESIS'; n bigint:=0; begin
  if not is_admin() then raise exception 'Admin only'; end if;
  for r in select * from ballots where election_id=p_election order by id loop
    n:=n+1;
    if r.prev_hash<>prev or r.hash<>encode(extensions.digest(prev||p_election||'|'||r.position_id||'|'||r.candidate_id||'|'||r.receipt,'sha256'),'hex')
    then return query select false,n,r.id; return; end if;
    prev:=r.hash; end loop;
  return query select true,n,null::bigint; end $$;

-- Generic audit trigger (who changed what; never ballot content)
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path=public as $$
declare j jsonb; begin
  if tg_op='DELETE' then j:=to_jsonb(old); else j:=to_jsonb(new); end if;
  perform audit(tg_op||' '||tg_table_name,coalesce(j->>'title',j->>'name',j->>'id'));
  if tg_op='DELETE' then return old; end if; return new; end $$;
create trigger aud_el after insert or update or delete on elections for each row execute function audit_row();
create trigger aud_pos after insert or update or delete on positions for each row execute function audit_row();
create trigger aud_cand after insert or update or delete on candidates for each row execute function audit_row();

-- ===== Storage: candidate photos (public read, admin write) =====
insert into storage.buckets(id,name,public) values('candidate-photos','candidate-photos',true) on conflict do nothing;
create policy "photos read" on storage.objects for select using (bucket_id='candidate-photos');
create policy "photos admin insert" on storage.objects for insert to authenticated with check (bucket_id='candidate-photos' and public.is_admin());
create policy "photos admin update" on storage.objects for update to authenticated using (bucket_id='candidate-photos' and public.is_admin());
create policy "photos admin delete" on storage.objects for delete to authenticated using (bucket_id='candidate-photos' and public.is_admin());

grant execute on function submit_nomination(bigint,bigint,text), review_nomination(bigint,boolean,text), get_nominations(),
  my_nominations(), import_voters(bigint,jsonb), remove_voter(bigint,text), get_student_overview(bigint),
  get_suspicious_logins(), get_audit_logs(int), verify_chain_detail(bigint) to authenticated;

-- Lock setup once ballots exist (integrity). Cascade deletes of a whole election are still allowed.
create or replace function public.lock_after_votes() returns trigger
language plpgsql security definer set search_path=public as $$
declare eid bigint; begin
  if tg_op='DELETE' then eid:=old.election_id; else eid:=new.election_id; end if;
  if exists(select 1 from elections where id=eid) and exists(select 1 from ballots where election_id=eid)
  then raise exception 'This election already has votes; positions and candidates are locked'; end if;
  if tg_op='DELETE' then return old; end if; return new; end $$;
create trigger lock_pos before insert or update or delete on positions for each row execute function lock_after_votes();
create trigger lock_cand before insert or update or delete on candidates for each row execute function lock_after_votes();
