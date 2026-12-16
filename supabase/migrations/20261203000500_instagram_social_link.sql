update public.site_settings
set social = social || jsonb_build_object(
 'Instagram', 'https://www.instagram.com/dallas_nepali_devotees?avpt=MWFleXZxYmZsZzAzcA%3D%3D&utm_source=qr'
)
where id is true;
