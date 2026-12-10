-- Optional demo data. Run after schema.sql and schema_addons.sql. Replace the emails with real test accounts.
with e as (insert into elections(title,description,start_at,end_at,nomination_start,nomination_end,campaign_start)
  values('Demo Union Election','Seed election for testing',now()-interval '1 hour',now()+interval '7 days',
         now()-interval '10 days',now()+interval '3 days',now()-interval '2 days') returning id)
, p as (insert into positions(election_id,name) select id,x from e,unnest(array['Chairperson','General Secretary']) x returning id)
insert into candidates(election_id,position_id,name,department,year,manifesto)
  select (select id from e),p.id,'Demo Candidate '||p.id,'Computer Science','3rd','Sample manifesto.' from p;
insert into eligible_voters(election_id,email,student_name)
  select id,v,'Test Student' from (select id from elections where title='Demo Union Election') e,
  unnest(array['student1@example.com','student2@example.com']) v;
