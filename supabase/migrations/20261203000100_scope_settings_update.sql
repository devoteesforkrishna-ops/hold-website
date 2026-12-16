-- Scope the singleton write explicitly for databases that enforce safe updates.
do $$
declare
 definition text := pg_get_functiondef('public.admin_api(text,jsonb)'::regprocedure);
 original text := $sql$retention_days=(args->>'retention_days')::integer;$sql$;
 scoped text := $sql$retention_days=(args->>'retention_days')::integer where id is true;$sql$;
begin
 if strpos(definition, scoped) > 0 then return; end if;
 if strpos(definition, original) = 0 then
  raise exception 'Expected settings update was not found in admin_api';
 end if;
 execute replace(definition, original, scoped);
end $$;
