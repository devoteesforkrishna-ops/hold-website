do $$
declare
 definition text := pg_get_functiondef('public.admin_api(text,jsonb)'::regprocedure);
 original text := $sql$vd.department_id=nullif(args->>'department','')::integer and (reviews_all or vd.department_id=me.department_id)$sql$;
 revised text := $sql$vd.department_id=nullif(args->>'department','')::integer and (reviews_all or vd.department_id=me.department_id)
     and (coalesce(args->>'department_match','')='' or (args->>'department_match'='primary' and vd.preference='Primary') or (args->>'department_match'='selected' and vd.preference<>'Assigned only'))$sql$;
 old_charts text := $sql$select jsonb_agg(distribution order by chart,label) from distribution$sql$;
 new_charts text := $sql$select jsonb_agg(to_jsonb(distribution)||jsonb_build_object('department_id',d.id) order by chart,label) from distribution
     left join public.departments d on distribution.chart in ('Primary department','All selected departments') and d.name=distribution.label$sql$;
begin
 if strpos(definition,original)=0 or strpos(definition,old_charts)=0 then
  raise exception 'Expected department chart queries were not found in admin_api';
 end if;
 execute replace(replace(definition,original,revised),old_charts,new_charts);
end $$;
