create table public.volunteer_photos (
 volunteer_id uuid primary key references public.volunteers on delete cascade,
 jpeg bytea not null check(octet_length(jpeg) between 10 and 786432
  and substring(jpeg from 1 for 3)=decode('ffd8ff','hex')
  and substring(jpeg from octet_length(jpeg)-1 for 2)=decode('ffd9','hex'))
);
alter table public.volunteer_photos enable row level security;
revoke all on public.volunteer_photos from public, anon, authenticated;

create function public.admin_volunteer_photo(target uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare me public.admin_profiles;
begin
 select * into me from public.admin_profiles where user_id=auth.uid();
 if me.user_id is null or not exists (
  select 1 from public.volunteers v where v.id=target and
   (me.role='super_admin' or (v.archived_at is null and exists (
    select 1 from public.volunteer_departments vd
    where vd.volunteer_id=v.id and vd.department_id=me.department_id
   )))
 ) then raise insufficient_privilege; end if;
 return (select replace(encode(jpeg,'base64'),chr(10),'') from public.volunteer_photos where volunteer_id=target);
end $$;
revoke all on function public.admin_volunteer_photo(uuid) from public, anon, authenticated;
grant execute on function public.admin_volunteer_photo(uuid) to authenticated;

do $$
declare
 definition text := pg_get_functiondef('public.create_registration(jsonb,uuid)'::regprocedure);
 marker text := $sql$ insert into public.volunteer_departments(volunteer_id,department_id,preference,leadership)$sql$;
begin
 if strpos(definition,marker)=0 then raise exception 'Expected registration insert was not found'; end if;
 execute replace(definition,marker,$sql$ if a->>'photo' is not null then
  insert into public.volunteer_photos(volunteer_id,jpeg) values(v.id,decode(a->>'photo','base64'));
 end if;
$sql$ || marker);
end $$;
