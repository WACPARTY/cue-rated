create or replace function public.grant_cue_rated_admin()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if lower(coalesce(new.email, '')) in ('fawolepeters@gmail.com', 'vectortheviper@gmail.com')
     and new.email_confirmed_at is not null then
    insert into public.admins (user_id) values (new.id) on conflict (user_id) do nothing;
  end if;
  return new;
end;
$function$;

drop trigger if exists on_auth_user_confirmed_cue_rated_admin on auth.users;
create trigger on_auth_user_confirmed_cue_rated_admin
after insert or update of email, email_confirmed_at on auth.users
for each row execute function public.grant_cue_rated_admin();
