alter table public.admin_profiles drop constraint admin_profiles_role_check;
alter table public.admin_profiles add constraint admin_profiles_role_check
 check(role in ('super_admin','application_admin','department_lead'));

do $$
declare
 definition text := pg_get_functiondef('public.admin_api(text,jsonb)'::regprocedure);
 change text[];
begin
 foreach change slice 1 in array array[
  array[$sql$elevated boolean; action_value text;$sql$, $sql$elevated boolean; application_admin boolean; reviews_all boolean; action_value text;$sql$],
  array[$sql$elevated:=me.role='super_admin';$sql$, $sql$elevated:=me.role='super_admin';
 application_admin:=me.role='application_admin';
 reviews_all:=elevated or application_admin;
 if application_admin and op='export' then raise insufficient_privilege; end if;$sql$],
  array[$sql$(elevated or vd.department_id=me.department_id)$sql$, $sql$(reviews_all or vd.department_id=me.department_id)$sql$],
  array[$sql$(elevated or a.department_id=me.department_id)$sql$, $sql$(reviews_all or a.department_id=me.department_id)$sql$],
  array[$sql$(elevated or n.department_id=me.department_id)$sql$, $sql$(reviews_all or n.department_id=me.department_id)$sql$],
  array[$sql$where (elevated or exists(select 1 from public.volunteer_departments$sql$, $sql$where (reviews_all or exists(select 1 from public.volunteer_departments$sql$],
  array[$sql$case when elevated then v.board_role$sql$, $sql$case when reviews_all then v.board_role$sql$],
  array[$sql$or (elevated and
     ((args->>'board_role'$sql$, $sql$or (reviews_all and
     ((args->>'board_role'$sql$],
  array[$sql$case when elevated then 'request_id' else 'board_role' end$sql$, $sql$case when reviews_all then 'request_id' else 'board_role' end$sql$],
  array[$sql$(v.archived_at is null and exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.department_id=me.department_id)))) then$sql$,
   $sql$(v.archived_at is null and (application_admin or exists(select 1 from public.volunteer_departments vd where vd.volunteer_id=v.id and vd.department_id=me.department_id))))) then$sql$],
  array[$sql$if op in ('archive','restore','delete','status') and not elevated then raise insufficient_privilege; end if;$sql$,
   $sql$if op in ('archive','restore','delete') and not elevated then raise insufficient_privilege; end if;
  if op='status' and not (elevated or (application_admin and coalesce(args->>'value','') in ('Under Review','Approved','Assigned'))) then raise insufficient_privilege; end if;$sql$],
  array[$sql$case when elevated then details else$sql$, $sql$case when reviews_all then details else$sql$],
  array[$sql$where volunteer_id=target and elevated)$sql$, $sql$where volunteer_id=target and reviews_all)$sql$],
  array[$sql$if not elevated and dept is distinct from me.department_id$sql$, $sql$if not reviews_all and dept is distinct from me.department_id$sql$]
 ] loop
  if strpos(definition,change[1])=0 then
   raise exception 'Expected admin_api fragment missing: %',change[1];
  end if;
  definition:=replace(definition,change[1],change[2]);
 end loop;
 execute definition;
end $$;

do $$
declare
 definition text := pg_get_functiondef('public.admin_volunteer_photo(uuid)'::regprocedure);
 original text := $sql$(v.archived_at is null and exists ($sql$;
 revised text := $sql$(v.archived_at is null and (me.role='application_admin' or exists ($sql$;
begin
 if strpos(definition,original)=0 or strpos(definition,$sql$   )))$sql$)=0 then
  raise exception 'Expected photo scope was not found';
 end if;
 execute replace(replace(definition,original,revised),$sql$   )))$sql$,$sql$   ))))$sql$);
end $$;
