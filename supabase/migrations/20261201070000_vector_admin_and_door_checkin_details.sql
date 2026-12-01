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

create or replace function public.check_in(ticket_code text)
returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare o orders; f fans;
begin
  if not is_admin() then raise exception 'Door team only'; end if;
  select * into o from orders where code = upper(trim(ticket_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'No ticket with that code.'); end if;
  select * into f from fans where user_id = o.user_id;
  if o.status <> 'paid' then
    return jsonb_build_object('ok', false, 'reason', 'This ticket was never paid for.',
      'ticket', jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'name', f.name));
  end if;
  if o.checked_in_at is not null then
    return jsonb_build_object('ok', false, 'already', true, 'reason', 'This ticket has already been scanned.',
      'checked_in_at', o.checked_in_at,
      'ticket', jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'name', f.name));
  end if;
  update orders set checked_in_at = now() where id = o.id returning * into o;
  return jsonb_build_object('ok', true, 'checked_in_at', o.checked_in_at,
    'ticket', jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'name', f.name));
end $function$;

drop trigger if exists on_auth_user_confirmed_cue_rated_admin on auth.users;
create trigger on_auth_user_confirmed_cue_rated_admin
after insert or update of email, email_confirmed_at on auth.users
for each row execute function public.grant_cue_rated_admin();
