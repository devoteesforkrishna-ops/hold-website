do $$
declare
 definition text := pg_get_functiondef('public.create_registration(jsonb,uuid)'::regprocedure);
 original text := $sql$a->'agreements',1,s.privacy_version$sql$;
 revised text := $sql$a->'agreements',case jsonb_array_length(a->'agreements') when 7 then 2 else 1 end,s.privacy_version$sql$;
begin
 if strpos(definition, revised) > 0 then return; end if;
 if strpos(definition, original) = 0 then
  raise exception 'Expected agreement insert was not found in create_registration';
 end if;
 execute replace(definition, original, revised);
end $$;
