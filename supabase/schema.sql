-- Vector site — production database (Supabase / Postgres)
-- Run once in the Supabase SQL editor. Then: Authentication > Providers > enable "Anonymous sign-ins".
-- All reads and writes go through the functions below; tables have RLS on and no direct policies.

create extension if not exists pgcrypto;

create table if not exists admins (user_id uuid primary key references auth.users on delete cascade);

-- Auto-grant full admin access to the authorised founding and artist accounts after email confirmation.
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

create table if not exists config (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb
);
insert into config (id) values (1) on conflict do nothing;

create table if not exists fans (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null,
  phone text not null unique,
  email text,
  city text,
  consent boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  code text not null unique,
  seat_ids text[] not null,
  amount_kobo bigint not null default 0,
  status text not null default 'pending_payment' check (status in ('pending_payment', 'paid', 'expired')),
  paystack_ref text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table if not exists seats (
  id text primary key,                       -- e.g. "F-A-12"
  user_id uuid references auth.users on delete set null,
  order_id uuid references orders on delete set null,
  status text not null check (status in ('held', 'paid')),
  held_until timestamptz
);

create table if not exists votes (
  user_id uuid primary key references auth.users on delete cascade,
  song_ids text[] not null,
  ticket_holder boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table admins enable row level security;
alter table config enable row level security;
alter table fans enable row level security;
alter table orders enable row level security;
alter table seats enable row level security;
alter table votes enable row level security;

-- ---------- helpers ----------
create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create or replace function my_role() returns text language sql stable security definer set search_path = public as $$
  select case when is_admin() then 'admin' else 'fan' end;
$$;

create or replace function cfg_int(path text[], fallback int) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (data #>> path)::int from config where id = 1), fallback);
$$;

create or replace function release_expired_holds() returns void language sql security definer set search_path = public as $$
  delete from seats where status = 'held' and held_until < now();
  update orders set status = 'expired' where status = 'pending_payment' and created_at < now() - interval '15 minutes';
$$;

create or replace function holds_ticket(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from orders where user_id = uid and status = 'paid');
$$;

-- ---------- public reads ----------
create or replace function public_state() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform release_expired_holds();
  return jsonb_build_object(
    'config', (select data from config where id = 1),
    'tally', coalesce((select jsonb_agg(jsonb_build_object('song_id', s, 'votes', n) order by n desc)
                       from (select unnest(song_ids) s, count(*) n from votes group by 1) t), '[]'::jsonb),
    'seats_taken', coalesce((select jsonb_agg(id) from seats), '[]'::jsonb),
    'meter', (select count(*) from fans) + (select count(*) from votes) + (select count(distinct user_id) from orders where status = 'paid')
  );
end $$;

create or replace function my_state() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'fan', (select to_jsonb(f) - 'user_id' from fans f where f.user_id = auth.uid()),
    'ticket', (select jsonb_build_object('code', code, 'seats', seat_ids, 'status', status, 'amount_kobo', amount_kobo)
               from orders where user_id = auth.uid() and status <> 'expired' order by (status = 'paid') desc, created_at desc limit 1),
    'vote', (select jsonb_build_object('songs', song_ids) from votes where user_id = auth.uid())
  );
$$;

-- ---------- fan actions ----------
create or replace function join_fan(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce((p->>'consent')::boolean, false) is not true then raise exception 'Consent is required'; end if;
  if length(regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g')) < 10 then raise exception 'Enter a full WhatsApp number'; end if;
  insert into fans (user_id, name, phone, email, city, consent)
  values (auth.uid(), left(p->>'name', 80), p->>'phone', nullif(left(p->>'email', 120), ''), left(p->>'city', 60), true)
  on conflict (user_id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email, city = excluded.city, consent = true;
exception when unique_violation then
  raise exception 'That number is already in the Pit on another device';
end $$;

create or replace function reserve_seats(seat_ids text[], p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  max_seats int := 6;
  o orders;
  amount bigint := 0;
  sid text;
  price numeric;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce(array_length(seat_ids, 1), 0) = 0 then raise exception 'Pick at least one seat'; end if;
  if array_length(seat_ids, 1) > max_seats then raise exception 'Up to % seats per order', max_seats; end if;
  if coalesce(p->>'email', '') = '' then raise exception 'Email is needed for your payment receipt'; end if;
  perform join_fan(p);
  perform release_expired_holds();

  foreach sid in array seat_ids loop
    price := (select (data #>> array['prices', split_part(sid, '-', 1)])::numeric from config where id = 1);
    if price is null then raise exception 'Prices are not set yet for %', split_part(sid, '-', 1); end if;
    amount := amount + (price * 100)::bigint;
  end loop;

  insert into orders (user_id, code, seat_ids, amount_kobo)
  values (uid, 'VTV-' || upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 6)), seat_ids, amount)
  returning * into o;

  begin
    insert into seats (id, user_id, order_id, status, held_until)
    select unnest(seat_ids), uid, o.id, 'held', now() + interval '15 minutes';
  exception when unique_violation then
    raise exception 'One of those seats was just taken. Pick again.';
  end;

  return jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'status', o.status, 'amount_kobo', o.amount_kobo);
end $$;

create or replace function cast_vote(song_ids text[]) returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  allowed int;
  clean text[];
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from fans where user_id = uid) then raise exception 'Join the Pit to vote'; end if;
  if coalesce((select (data #>> '{vote,open}')::boolean from config where id = 1), true) is not true then raise exception 'Voting is closed'; end if;
  allowed := case when holds_ticket(uid) then cfg_int('{vote,ticketPicks}', 5) else cfg_int('{vote,fanPicks}', 1) end;
  select array_agg(distinct s) into clean from unnest(song_ids) s where s ~ '^[a-z0-9-]{1,48}$';
  if coalesce(array_length(clean, 1), 0) = 0 then raise exception 'Pick at least one song'; end if;
  if array_length(clean, 1) > allowed then raise exception 'You can pick % song(s)', allowed; end if;
  insert into votes (user_id, song_ids, ticket_holder) values (uid, clean, holds_ticket(uid))
  on conflict (user_id) do update set song_ids = excluded.song_ids, ticket_holder = excluded.ticket_holder, updated_at = now();
end $$;

-- ---------- admin ----------
create or replace function save_config(patch jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Backstage only'; end if;
  update config set data = data || patch where id = 1;
end $$;

create or replace function list_fans() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Backstage only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'name', f.name, 'phone', f.phone, 'email', f.email, 'city', f.city, 'at', f.created_at,
      'ticket', (select jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'status', o.status)
                 from orders o where o.user_id = f.user_id and o.status = 'paid' order by o.paid_at desc limit 1))
    order by f.created_at desc) from fans f), '[]'::jsonb);
end $$;

-- Called only by the Paystack webhook (service role).
create or replace function mark_paid(order_code text, ref text, paid_kobo bigint) returns void language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where code = order_code for update;
  if not found then raise exception 'Unknown order %', order_code; end if;
  if o.status = 'paid' then return; end if;
  if paid_kobo < o.amount_kobo then raise exception 'Underpaid order %', order_code; end if;
  update orders set status = 'paid', paystack_ref = ref, paid_at = now() where id = o.id;
  insert into seats (id, user_id, order_id, status)
  select unnest(o.seat_ids), o.user_id, o.id, 'paid'
  on conflict (id) do update set status = 'paid', user_id = excluded.user_id, order_id = excluded.order_id, held_until = null;
end $$;

revoke all on function mark_paid(text, text, bigint) from public, anon, authenticated;
grant execute on function public_state(), my_state(), my_role(), join_fan(jsonb), reserve_seats(text[], jsonb), cast_vote(text[]), save_config(jsonb), list_fans() to anon, authenticated;

-- First admin: after the team member signs in once, run
--   insert into admins (user_id) values ('<their auth user id>');

-- ---------- v2: crowd energy and weekly voems ----------
create table if not exists energy (
  user_id uuid primary key references auth.users on delete cascade,
  charges int not null default 0,
  today int not null default 0,
  day date not null default current_date,
  last_at timestamptz
);
create table if not exists voems (
  id text primary key,
  n int not null unique,
  title text,
  lines text[] not null,
  date_label text,
  audio_url text,
  published_at timestamptz not null default now()
);
alter table energy enable row level security;
alter table voems enable row level security;

create or replace function energy_total() returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(charges) from energy), 0)
       + 5 * (select count(*) from fans)
       + 5 * (select count(*) from votes)
       + 20 * (select count(distinct user_id) from orders where status = 'paid');
$$;

-- One charge per 1.2 s, at most 300 a day per fan.
create or replace function add_energy() returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); e energy;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  insert into energy (user_id) values (uid) on conflict do nothing;
  select * into e from energy where user_id = uid for update;
  if e.day <> current_date then e.today := 0; end if;
  if e.last_at is not null and e.last_at > now() - interval '1200 milliseconds' then raise exception 'Hold again in a second'; end if;
  if e.today >= 300 then raise exception 'That is all your energy for today. Come back tomorrow.'; end if;
  update energy set charges = charges + 1, today = e.today + 1, day = current_date, last_at = now() where user_id = uid returning * into e;
  return jsonb_build_object('mine', e.charges, 'total', energy_total());
end $$;

create or replace function save_voem(v jsonb) returns void language plpgsql security definer set search_path = public as $$
declare vn int := (v->>'n')::int;
begin
  if not is_admin() then raise exception 'Backstage only'; end if;
  insert into voems (id, n, title, lines, date_label, audio_url)
  values ('v' || lpad(vn::text, 3, '0'), vn, v->>'title', array(select jsonb_array_elements_text(v->'lines')), v->>'date', nullif(v->>'audio', ''))
  on conflict (id) do update set title = excluded.title, lines = excluded.lines, date_label = excluded.date_label, audio_url = excluded.audio_url;
end $$;

create or replace function delete_voem(voem_id text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Backstage only'; end if;
  delete from voems where id = voem_id;
end $$;

-- public_state v2: adds voems and the full energy meter
create or replace function public_state() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform release_expired_holds();
  return jsonb_build_object(
    'config', (select data from config where id = 1),
    'tally', coalesce((select jsonb_agg(jsonb_build_object('song_id', s, 'votes', n) order by n desc)
                       from (select unnest(song_ids) s, count(*) n from votes group by 1) t), '[]'::jsonb),
    'seats_taken', coalesce((select jsonb_agg(id) from seats), '[]'::jsonb),
    'meter', energy_total(),
    'voems', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'n', n, 'title', title, 'lines', lines, 'date', date_label, 'audio', audio_url) order by n desc) from voems), '[]'::jsonb)
  );
end $$;

grant execute on function add_energy(), save_voem(jsonb), delete_voem(text) to anon, authenticated;

-- ---------- v3: door check-in, phone verification, ticket email ----------
alter table orders add column if not exists checked_in_at timestamptz;
alter table orders add column if not exists email_sent_at timestamptz;

-- Door team (admins) scan a QR or type a code. Each ticket gets in once.
create or replace function check_in(ticket_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders; f fans;
begin
  if not is_admin() then raise exception 'Door team only'; end if;
  select * into o from orders where code = upper(trim(ticket_code)) for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'No ticket with that code.'); end if;
  if o.status <> 'paid' then return jsonb_build_object('ok', false, 'reason', 'This ticket was never paid for.'); end if;
  select * into f from fans where user_id = o.user_id;
  if o.checked_in_at is not null then
    return jsonb_build_object('ok', false, 'already', true, 'reason', 'Already checked in at ' || to_char(o.checked_in_at at time zone 'Africa/Lagos', 'HH24:MI'),
      'ticket', jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'name', f.name));
  end if;
  update orders set checked_in_at = now() where id = o.id;
  return jsonb_build_object('ok', true, 'ticket', jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'name', f.name));
end $$;
grant execute on function check_in(text) to authenticated;

-- Votes need a verified phone once config.requirePhoneCode is true:
--   update config set data = data || '{"requirePhoneCode": true}' where id = 1;
create or replace function phone_ok(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select not coalesce((select (data->>'requirePhoneCode')::boolean from config where id = 1), false)
      or exists (select 1 from auth.users where id = uid and phone_confirmed_at is not null);
$$;

create or replace function cast_vote(song_ids text[]) returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  allowed int;
  clean text[];
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from fans where user_id = uid) then raise exception 'Join the Pit to vote'; end if;
  if not phone_ok(uid) then raise exception 'Verify your number to vote'; end if;
  if coalesce((select (data #>> '{vote,open}')::boolean from config where id = 1), true) is not true then raise exception 'Voting is closed'; end if;
  allowed := case when holds_ticket(uid) then cfg_int('{vote,ticketPicks}', 5) else cfg_int('{vote,fanPicks}', 1) end;
  select array_agg(distinct s) into clean from unnest(song_ids) s where s ~ '^[a-z0-9-]{1,48}$';
  if coalesce(array_length(clean, 1), 0) = 0 then raise exception 'Pick at least one song'; end if;
  if array_length(clean, 1) > allowed then raise exception 'You can pick % song(s)', allowed; end if;
  insert into votes (user_id, song_ids, ticket_holder) values (uid, clean, holds_ticket(uid))
  on conflict (user_id) do update set song_ids = excluded.song_ids, ticket_holder = excluded.ticket_holder, updated_at = now();
end $$;

-- =====================================================================================
-- v4: pay by bank transfer, proof on WhatsApp, an admin confirms. Plus cue guesses and hype.
--   pending_payment (seats held)  ->  proof_sent (fan tapped "I've paid")  ->  paid (admin)  |  rejected (admin, seats freed)
--   pending_payment past its hold ->  expired (seats freed). Orders with proof never auto-expire: a person decides.
-- =====================================================================================
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check check (status in ('pending_payment', 'proof_sent', 'paid', 'rejected', 'expired'));
alter table orders add column if not exists held_until timestamptz;
alter table orders add column if not exists proof_at timestamptz;
alter table orders add column if not exists decided_at timestamptz;
alter table orders add column if not exists decided_by uuid references auth.users on delete set null;
create index if not exists orders_status_idx on orders (status, created_at);

-- default price until backstage sets one: the poster's 20K naira
update config set data = data || '{"prices": {"T": 20000, "F": 20000, "M": 20000, "B": 20000}}'::jsonb where id = 1 and not (data ? 'prices');

create or replace function release_expired_holds() returns void language sql security definer set search_path = public as $$
  update orders set status = 'expired' where status = 'pending_payment' and held_until < now();
  delete from seats s using orders o where s.order_id = o.id and s.status = 'held' and o.status in ('expired', 'rejected');
$$;

create or replace function reserve_seats(seat_ids text[], p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  max_seats int := 6;
  hold_h int := cfg_int('{payment,holdHours}', 24);
  o orders;
  amount bigint := 0;
  sid text;
  price numeric;
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if coalesce(array_length(seat_ids, 1), 0) = 0 then raise exception 'Pick at least one seat'; end if;
  if array_length(seat_ids, 1) > max_seats then raise exception 'Up to % seats per order', max_seats; end if;
  perform release_expired_holds();
  if exists (select 1 from orders where user_id = uid and status in ('pending_payment', 'proof_sent', 'paid')) then
    raise exception 'You already have an order in. To add seats, message us on WhatsApp.';
  end if;
  perform join_fan(p);
  foreach sid in array seat_ids loop
    if sid !~ '^[A-Z]-[A-Z0-9]{1,3}-[0-9]{1,3}$' then raise exception 'Unknown seat %', sid; end if;
    price := (select (data #>> array['prices', split_part(sid, '-', 1)])::numeric from config where id = 1);
    if price is null then raise exception 'Prices are not set yet for %', split_part(sid, '-', 1); end if;
    amount := amount + (price * 100)::bigint;
  end loop;
  insert into orders (user_id, code, seat_ids, amount_kobo, held_until)
  values (uid, 'VTV-' || upper(substr(encode(extensions.gen_random_bytes(6), 'hex'), 1, 6)), seat_ids, amount, now() + make_interval(hours => hold_h))
  returning * into o;
  begin
    insert into seats (id, user_id, order_id, status, held_until)
    select unnest(seat_ids), uid, o.id, 'held', o.held_until;
  exception when unique_violation then
    raise exception 'One of those seats was just taken. Pick again.';
  end;
  return jsonb_build_object('code', o.code, 'seats', o.seat_ids, 'status', o.status, 'amount_kobo', o.amount_kobo, 'held_until', o.held_until);
end $$;

-- the fan taps "I've paid" (the screenshot itself goes to WhatsApp)
create or replace function claim_payment(order_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where code = upper(trim(order_code)) and user_id = auth.uid() for update;
  if not found then raise exception 'No order with that code on this device'; end if;
  if o.status = 'pending_payment' then update orders set status = 'proof_sent', proof_at = now() where id = o.id returning * into o;
  elsif o.status in ('expired', 'rejected') then raise exception 'This hold has ended. Message us on WhatsApp and we will sort it out.';
  end if;
  return jsonb_build_object('code', o.code, 'status', o.status);
end $$;

-- admin: confirm a transfer. Works from proof_sent, pending_payment, or even after a release if the seats are still free.
create or replace function confirm_payment(order_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders; clash text;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  select * into o from orders where code = upper(trim(order_code)) for update;
  if not found then raise exception 'Unknown order %', order_code; end if;
  if o.status = 'paid' then return jsonb_build_object('code', o.code, 'status', 'paid'); end if;
  select s.id into clash from seats s where s.id = any(o.seat_ids) and s.order_id is distinct from o.id limit 1;
  if clash is not null then raise exception 'Seat % now belongs to another order. Move this fan to new seats first.', clash; end if;
  update orders set status = 'paid', paid_at = now(), decided_at = now(), decided_by = auth.uid() where id = o.id returning * into o;
  insert into seats (id, user_id, order_id, status)
  select unnest(o.seat_ids), o.user_id, o.id, 'paid'
  on conflict (id) do update set status = 'paid', held_until = null;
  return jsonb_build_object('code', o.code, 'status', o.status);
end $$;

-- admin: no matching payment, or the hold ran out. Seats go back on sale.
create or replace function reject_payment(order_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  select * into o from orders where code = upper(trim(order_code)) for update;
  if not found then raise exception 'Unknown order %', order_code; end if;
  if o.status = 'paid' then raise exception 'That order is paid. Refund it first, then release.'; end if;
  update orders set status = 'rejected', decided_at = now(), decided_by = auth.uid() where id = o.id returning * into o;
  delete from seats where order_id = o.id;
  return jsonb_build_object('code', o.code, 'status', o.status);
end $$;

create or replace function list_orders() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  perform release_expired_holds();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'code', o.code, 'seats', o.seat_ids, 'amount_kobo', o.amount_kobo, 'status', o.status,
      'at', o.created_at, 'heldUntil', o.held_until, 'proofAt', o.proof_at, 'checkedIn', o.checked_in_at,
      'payment', case when o.decided_at is not null then jsonb_build_object('at', o.decided_at) end,
      'fan', jsonb_build_object('name', f.name, 'phone', f.phone, 'email', f.email))
    order by o.created_at desc) from orders o left join fans f on f.user_id = o.user_id), '[]'::jsonb);
end $$;

-- ---------- cues: guesses for locked cues, hype for revealed ones ----------
create table if not exists cue_guesses (
  user_id uuid not null references auth.users on delete cascade,
  cue_n int not null check (cue_n between 1 and 14),
  song text not null check (length(song) between 1 and 60),
  at timestamptz not null default now(),
  primary key (user_id, cue_n)
);
create table if not exists cue_hype (
  user_id uuid not null references auth.users on delete cascade,
  cue_n int not null check (cue_n between 1 and 14),
  at timestamptz not null default now(),
  primary key (user_id, cue_n)
);
alter table cue_guesses enable row level security;
alter table cue_hype enable row level security;

create or replace function cue_revealed(n int) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select length(trim(c->>'title')) > 0 from config, jsonb_array_elements(coalesce(data->'cues', '[]'::jsonb)) c where id = 1 and (c->>'n')::int = n limit 1), false);
$$;

create or replace function guess_cue(cue_n int, song text) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); clean text := left(trim(regexp_replace(coalesce(song, ''), '\s+', ' ', 'g')), 60);
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if cue_n not between 1 and 14 then raise exception 'There are 14 cues'; end if;
  if clean = '' then raise exception 'Pick a song'; end if;
  if cue_revealed(cue_n) then raise exception 'Cue % is already revealed', cue_n; end if;
  insert into cue_guesses (user_id, cue_n, song) values (uid, guess_cue.cue_n, clean)
  on conflict on constraint cue_guesses_pkey do update set song = excluded.song, at = now();
end $$;

create or replace function hype_cue(cue_n int) returns boolean language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if cue_n not between 1 and 14 then raise exception 'There are 14 cues'; end if;
  delete from cue_hype h where h.user_id = uid and h.cue_n = hype_cue.cue_n;
  if found then return false; end if;
  insert into cue_hype (user_id, cue_n) values (uid, hype_cue.cue_n);
  return true;
end $$;

create or replace function cue_stats() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'guesses', coalesce((select jsonb_object_agg(n, songs) from (
        select cue_n::text n, jsonb_object_agg(song, k) songs from (select cue_n, song, count(*) k from cue_guesses group by 1, 2) a group by 1) b), '{}'::jsonb),
    'hype', coalesce((select jsonb_object_agg(cue_n::text, k) from (select cue_n, count(*) k from cue_hype group by 1) h), '{}'::jsonb));
$$;

-- public_state v4: adds cue stats
create or replace function public_state() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform release_expired_holds();
  return jsonb_build_object(
    'config', (select data from config where id = 1),
    'tally', coalesce((select jsonb_agg(jsonb_build_object('song_id', s, 'votes', n) order by n desc)
                       from (select unnest(song_ids) s, count(*) n from votes group by 1) t), '[]'::jsonb),
    'seats_taken', coalesce((select jsonb_agg(id) from seats), '[]'::jsonb),
    'meter', energy_total(),
    'voems', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'n', n, 'title', title, 'lines', lines, 'date', date_label, 'audio', audio_url) order by n desc) from voems), '[]'::jsonb),
    'cue_stats', cue_stats()
  );
end $$;

-- my_state v4: active order first, plus my guesses and hype
create or replace function my_state() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'fan', (select to_jsonb(f) - 'user_id' from fans f where f.user_id = auth.uid()),
    'ticket', (select jsonb_build_object('code', code, 'seats', seat_ids, 'status', status, 'amount_kobo', amount_kobo, 'held_until', held_until, 'proof_at', proof_at)
               from orders where user_id = auth.uid()
               order by case status when 'paid' then 0 when 'proof_sent' then 1 when 'pending_payment' then 2 else 3 end, created_at desc limit 1),
    'vote', (select jsonb_build_object('songs', song_ids) from votes where user_id = auth.uid()),
    'guesses', coalesce((select jsonb_object_agg(cue_n::text, song) from cue_guesses where user_id = auth.uid()), '{}'::jsonb),
    'hype', coalesce((select jsonb_object_agg(cue_n::text, true) from cue_hype where user_id = auth.uid()), '{}'::jsonb)
  );
$$;

revoke all on function confirm_payment(text), reject_payment(text), list_orders() from public;
grant execute on function reserve_seats(text[], jsonb), claim_payment(text), guess_cue(int, text), hype_cue(int), public_state(), my_state() to anon, authenticated;
grant execute on function confirm_payment(text), reject_payment(text), list_orders() to authenticated;

-- v4.1: the fan says on the site who paid and from which bank; the team matches it on the statement (no WhatsApp)
alter table orders add column if not exists sender_name text;
alter table orders add column if not exists sender_bank text;
alter table orders add column if not exists sender_amount numeric;
drop function if exists claim_payment(text);
create or replace function claim_payment(order_code text, sender_name text default null, sender_bank text default null, sender_amount numeric default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders;
begin
  select * into o from orders where code = upper(trim(order_code)) and user_id = auth.uid() for update;
  if not found then raise exception 'No order with that code on this device'; end if;
  if o.status in ('expired', 'rejected') then raise exception 'This hold has ended. Call us with your transfer details and we will sort it out.'; end if;
  if o.status in ('pending_payment', 'proof_sent') then
    update orders set status = 'proof_sent', proof_at = coalesce(proof_at, now()),
      sender_name = left(nullif(trim(claim_payment.sender_name), ''), 80), sender_bank = left(nullif(trim(claim_payment.sender_bank), ''), 40),
      sender_amount = case when claim_payment.sender_amount between 0 and 100000000 then claim_payment.sender_amount end
    where id = o.id returning * into o;
  end if;
  return jsonb_build_object('code', o.code, 'status', o.status);
end $$;
grant execute on function claim_payment(text, text, text, numeric) to anon, authenticated;

create or replace function list_orders() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  perform release_expired_holds();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'code', o.code, 'seats', o.seat_ids, 'amount_kobo', o.amount_kobo, 'status', o.status,
      'at', o.created_at, 'heldUntil', o.held_until, 'proofAt', o.proof_at, 'checkedIn', o.checked_in_at,
      'claim', case when o.sender_name is not null or o.sender_bank is not null then jsonb_build_object('name', o.sender_name, 'bank', o.sender_bank, 'amount', o.sender_amount) end,
      'payment', case when o.decided_at is not null then jsonb_build_object('at', o.decided_at) end,
      'fan', jsonb_build_object('name', f.name, 'phone', f.phone, 'email', f.email))
    order by o.created_at desc) from orders o left join fans f on f.user_id = o.user_id), '[]'::jsonb);
end $$;

create or replace function my_state() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'fan', (select to_jsonb(f) - 'user_id' from fans f where f.user_id = auth.uid()),
    'ticket', (select jsonb_build_object('code', code, 'seats', seat_ids, 'status', status, 'amount_kobo', amount_kobo, 'held_until', held_until, 'proof_at', proof_at,
                 'claim', case when sender_name is not null then jsonb_build_object('name', sender_name, 'bank', sender_bank, 'amount', sender_amount) end)
               from orders where user_id = auth.uid()
               order by case status when 'paid' then 0 when 'proof_sent' then 1 when 'pending_payment' then 2 else 3 end, created_at desc limit 1),
    'vote', (select jsonb_build_object('songs', song_ids) from votes where user_id = auth.uid()),
    'guesses', coalesce((select jsonb_object_agg(cue_n::text, song) from cue_guesses where user_id = auth.uid()), '{}'::jsonb),
    'hype', coalesce((select jsonb_object_agg(cue_n::text, true) from cue_hype where user_id = auth.uid()), '{}'::jsonb)
  );
$$;
