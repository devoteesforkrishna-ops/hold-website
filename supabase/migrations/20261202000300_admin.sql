create function public.admin_api(op text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 me public.admin_profiles; target uuid; dept integer; result jsonb; elevated boolean; action_value text;
 row_count integer; take_count integer; skip_count integer; subject uuid; config_changed boolean;
begin
 select * into me from public.admin_profiles where user_id=auth.uid();
 if me.user_id is null then raise insufficient_privilege; end if;
 elevated:=me.role='super_admin';
 if op='profile' then return to_jsonb(me); end if;
 if op in ('list','export','metrics') then
  if op='export' then insert into public.activity_logs(actor_id,action,detail) values(me.user_id,'export',jsonb_build_object('department_id',me.department_id)); end if;
  take_count:=case when op='export' then 1001 else 20 end;
  skip_count:=case when op='export' then 0 else greatest(0,least(100000,coalesce((args->>'offset')::integer,0))) end;
  with visible as (
   select v.id,v.reference,v.first_name,v.last_name,v.email,v.phone,v.status,v.created_at,v.leadership,v.archived_at,
    av.hours,av.mode,sk.selected,
    (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'preference',vd.preference,'assignment',vd.assignment) order by d.display_order),'[]')
     from public.volunteer_departments vd join public.departments d on d.id=vd.department_id
     where vd.volunteer_id=v.id and (elevated or vd.department_id=me.department_id)) as departments,
    not exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.assignment in ('Assigned','Active') and (elevated or vd.department_id=me.department_id)) as unassigned
   from public.volunteers v join public.volunteer_availability av on av.volunteer_id=v.id join public.volunteer_skills sk on sk.volunteer_id=v.id
   where (elevated or exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.department_id=me.department_id))
    and ((v.archived_at is null and coalesce(args->>'archive','')<>'archived') or (elevated and v.archived_at is not null and args->>'archive'='archived'))
    and (coalesce(args->>'search','')='' or strpos(lower(concat_ws(' ',v.first_name,v.last_name,v.email,v.phone,v.reference)),lower(args->>'search'))>0)
    and (coalesce(args->>'status','')='' or v.status=args->>'status')
    and (coalesce(args->>'from','')='' or v.created_at>=nullif(args->>'from','')::date)
    and (coalesce(args->>'to','')='' or v.created_at<nullif(args->>'to','')::date+1)
    and (coalesce(args->>'leadership','')='' or v.leadership=(args->>'leadership')::boolean)
    and (coalesce(args->>'skill','')='' or sk.selected ? (args->>'skill'))
    and (coalesce(args->>'hours','')='' or av.hours=args->>'hours')
    and (coalesce(args->>'mode','')='' or av.mode=args->>'mode')
    and (coalesce(args->>'department','')='' or exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.department_id=nullif(args->>'department','')::integer and (elevated or vd.department_id=me.department_id)))
  ), page as (
   select visible.*,row_number() over(order by
     case when args->>'sort'='name' then lower(last_name||' '||first_name) end,
     case when args->>'sort'='status' then status end,
     case when args->>'sort'='oldest' then created_at end asc,
     created_at desc,id) as row_order from visible
  ), distribution as (
   select 'Application status' as chart,status as label,count(*) as count from visible group by status
   union all select 'Registration trends',to_char(created_at at time zone 'UTC','YYYY-MM'),count(*) from visible group by 2
   union all select 'Monthly availability',hours,count(*) from visible group by hours
   union all select 'Skills',skill.value,count(*) from visible cross join lateral jsonb_array_elements_text(selected) skill group by skill.value
   union all select 'Primary department',d.value->>'name',count(*) from visible cross join lateral jsonb_array_elements(departments) d where d.value->>'preference'='Primary' group by 2
   union all select 'All selected departments',d.value->>'name',count(*) from visible cross join lateral jsonb_array_elements(departments) d where d.value->>'preference'<>'Assigned only' group by 2
  )
  select case when op='metrics' then jsonb_build_object('summary',jsonb_build_object(
    'Total registrations',count(*),'New applications',count(*) filter(where status='New'),'Under review',count(*) filter(where status='Under Review'),
    'Approved volunteers',count(*) filter(where status='Approved'),'Active volunteers',count(*) filter(where status='Active'),
    'Leadership applicants',count(*) filter(where leadership),'Unassigned volunteers',count(*) filter(where unassigned)),
    'charts',coalesce((select jsonb_agg(distribution order by chart,label) from distribution),'[]'))
   else jsonb_build_object('total',count(*),'rows',coalesce((select jsonb_agg(to_jsonb(p)-'row_order' order by p.row_order) from (select * from page order by row_order limit take_count offset skip_count)p),'[]')) end
  into result from visible;
  return result;
 end if;
 if op in ('detail','status','assignment','note','archive','restore','delete') then
  target:=(args->>'id')::uuid;
  if op in ('archive','restore','delete','status') and not elevated then raise insufficient_privilege; end if;
  if not exists(select 1 from public.volunteers v where v.id=target and (elevated or (v.archived_at is null and exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.department_id=me.department_id)))) then raise insufficient_privilege; end if;
  if op='detail' then
   return jsonb_build_object('volunteer',(select to_jsonb(v)-'request_id' from public.volunteers v where id=target),
    'departments',(select coalesce(jsonb_agg(to_jsonb(vd)||jsonb_build_object('name',d.name)),'[]') from public.volunteer_departments vd join public.departments d on d.id=vd.department_id where volunteer_id=target and (elevated or vd.department_id=me.department_id)),
    'answers',(select coalesce(jsonb_agg(to_jsonb(a) order by a.department_id,a.question_id),'[]') from public.volunteer_answers a where volunteer_id=target and (elevated or a.department_id=me.department_id)),
    'availability',(select details from public.volunteer_availability where volunteer_id=target),
    'skills',(select case when elevated then details else details-'resources'-'projects'-'comments' end from public.volunteer_skills where volunteer_id=target),
    'agreements',(select to_jsonb(a)-'volunteer_id' from public.volunteer_agreements a where volunteer_id=target and elevated),
    'notes',(select coalesce(jsonb_agg(n order by n.created_at desc),'[]') from public.admin_notes n where volunteer_id=target and (elevated or n.department_id=me.department_id)));
  elsif op='status' then
   update public.volunteers set status=args->>'value' where id=target;
  elsif op='assignment' then
   dept:=(args->>'department')::integer;
   if not elevated and dept is distinct from me.department_id then raise insufficient_privilege; end if;
   insert into public.volunteer_departments(volunteer_id,department_id,preference,leadership,assignment)
   values(target,dept,'Assigned only',false,args->>'value')
   on conflict(volunteer_id,department_id) do update set assignment=excluded.assignment;
  elsif op='note' then
   insert into public.admin_notes(volunteer_id,department_id,author_id,body) values(target,me.department_id,me.user_id,trim(args->>'body'));
  elsif op='archive' then
   update public.volunteers set archived_at=coalesce(archived_at,now()) where id=target;
  elsif op='restore' then
   update public.volunteers set archived_at=null where id=target;
  elsif op='delete' then
   delete from public.volunteers v using public.site_settings s where v.id=target and v.archived_at<=now()-make_interval(days=>s.retention_days);
   get diagnostics row_count=row_count;
   if row_count=0 then raise check_violation; end if;
   target:=null;
  end if;
  if target is not null then update public.volunteers set updated_at=now() where id=target; end if;
  insert into public.activity_logs(actor_id,volunteer_id,action,detail) values(me.user_id,target,op,jsonb_strip_nulls(jsonb_build_object('value',case when op in ('status','assignment') then args->>'value' end,'department',dept)));
  return '{}'::jsonb;
 end if;
 if not elevated then raise insufficient_privilege; end if;
 if op='configuration' then
  return jsonb_build_object('departments',(select coalesce(jsonb_agg(d order by display_order,id),'[]') from public.departments d),'questions',(select coalesce(jsonb_agg(q order by position,id),'[]') from public.department_questions q),'settings',(select to_jsonb(s) from public.site_settings s),
   'admins',(select coalesce(jsonb_agg(p),'[]') from public.admin_profiles p));
 elsif op='audit' then
  return (select coalesce(jsonb_agg(l order by l.id desc),'[]') from (select * from public.activity_logs order by id desc limit 200)l);
 end if;
 perform pg_advisory_xact_lock(61422);
 if not exists(select 1 from public.admin_profiles where user_id=me.user_id and role='super_admin') then raise insufficient_privilege; end if;
 if op='department' then
  dept:=nullif(args->>'id','')::integer;
  if dept is null then
   insert into public.departments(name,description,lead,activities,active,display_order) values(trim(args->>'name'),trim(args->>'description'),trim(args->>'lead'),args->'activities',(args->>'active')::boolean,(args->>'display_order')::integer) returning id into dept;
  else
   update public.departments set name=trim(args->>'name'),description=trim(args->>'description'),lead=trim(args->>'lead'),activities=args->'activities',active=(args->>'active')::boolean,display_order=(args->>'display_order')::integer where id=dept;
  end if;
 elsif op='question' then
  dept:=(args->>'department_id')::integer;
  if jsonb_array_length(args->'options')>80 or (args->>'type' in ('multi','radio','select') and jsonb_array_length(args->'options')<1) then raise check_violation; end if;
  if nullif(args->>'id','') is null then
   insert into public.department_questions(department_id,label,type,options,required,position,active) values(dept,trim(args->>'label'),args->>'type',args->'options',(args->>'required')::boolean,(args->>'position')::integer,(args->>'active')::boolean);
  else
   update public.department_questions q set label=trim(args->>'label'),type=args->>'type',options=args->'options',required=(args->>'required')::boolean,position=(args->>'position')::integer,active=(args->>'active')::boolean,
    version=q.version+case when (q.label,q.type,q.options,q.required,q.active) is distinct from (trim(args->>'label'),args->>'type',args->'options',(args->>'required')::boolean,(args->>'active')::boolean) then 1 else 0 end
   where q.id=(args->>'id')::integer and q.department_id=dept;
  end if;
 elsif op='settings' then
  if (args->>'privacy_approved')::boolean and (trim(args->>'contact_email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or trim(args->>'privacy_notice')='') then raise check_violation; end if;
  select (s.privacy_notice,s.contact_email) is distinct from (trim(args->>'privacy_notice'),trim(args->>'contact_email')) into config_changed from public.site_settings s;
  update public.site_settings set contact_email=trim(args->>'contact_email'),contact_phone=trim(args->>'contact_phone'),address=trim(args->>'address'),social=args->'social',about=trim(args->>'about'),registration_number=trim(args->>'registration_number'),achievements=trim(args->>'achievements'),impact=trim(args->>'impact'),
   privacy_version=privacy_version+case when config_changed then 1 else 0 end, privacy_notice=trim(args->>'privacy_notice'),privacy_approved=(args->>'privacy_approved')::boolean,retention_days=(args->>'retention_days')::integer;
 elsif op='permissions' then
  subject:=(args->>'user_id')::uuid;
  if subject=me.user_id then raise insufficient_privilege; end if;
  if args->>'role'='remove' then delete from public.admin_profiles where user_id=subject;
  else insert into public.admin_profiles(user_id,role,department_id) values(subject,args->>'role',nullif(args->>'department_id','')::integer)
   on conflict(user_id) do update set role=excluded.role, department_id=excluded.department_id; end if;
 else raise invalid_parameter_value;
 end if;
 insert into public.activity_logs(actor_id,action,detail) values(me.user_id,op,jsonb_strip_nulls(jsonb_build_object('department',dept,'admin_id',subject)));
 return '{}'::jsonb;
end $$;
revoke all on function public.admin_api(text,jsonb) from public, anon, authenticated;
grant execute on function public.admin_api(text,jsonb) to authenticated;
