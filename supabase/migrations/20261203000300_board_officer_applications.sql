alter table public.volunteers add column board_role text
 check(board_role in ('President & Chairperson','Vice President','Secretary','Treasurer'));
create index on public.volunteers(board_role) where board_role is not null;

do $$
declare
 registration text := pg_get_functiondef('public.create_registration(jsonb,uuid)'::regprocedure);
 administrator text := pg_get_functiondef('public.admin_api(text,jsonb)'::regprocedure);
 original text;
 revised text;
begin
 original := $sql$experience,contact,flexible,leadership)$sql$;
 revised := $sql$experience,contact,flexible,leadership,board_role)$sql$;
 if strpos(registration, original)=0 then raise exception 'Registration column list changed'; end if;
 registration := replace(registration, original, revised);
 original := $sql$(pref->>'flexible')::boolean,(pref->>'leadership')::boolean)$sql$;
 revised := $sql$(pref->>'flexible')::boolean,(pref->>'leadership')::boolean,pref->>'board_role')$sql$;
 if strpos(registration, original)=0 then raise exception 'Registration value list changed'; end if;
 execute replace(registration, original, revised);

 original := $sql$v.leadership,v.archived_at,$sql$;
 revised := $sql$v.leadership,v.archived_at,case when elevated then v.board_role end as board_role,$sql$;
 if strpos(administrator, original)=0 then raise exception 'Admin row projection changed'; end if;
 administrator := replace(administrator, original, revised);
 original := $sql$and (coalesce(args->>'status','')='' or v.status=args->>'status')$sql$;
 revised := $sql$and (coalesce(args->>'status','')='' or v.status=args->>'status')
    and (coalesce(args->>'board_role','')='' or (elevated and
     ((args->>'board_role'='any' and v.board_role is not null) or v.board_role=args->>'board_role')))$sql$;
 if strpos(administrator, original)=0 then raise exception 'Admin filter clauses changed'; end if;
 administrator := replace(administrator, original, revised);
 original := $sql$to_jsonb(v)-'request_id' from public.volunteers v where id=target$sql$;
 revised := $sql$to_jsonb(v)-'request_id'-case when elevated then 'request_id' else 'board_role' end from public.volunteers v where id=target$sql$;
 if strpos(administrator, original)=0 then raise exception 'Admin detail projection changed'; end if;
 execute replace(administrator, original, revised);
end $$;
