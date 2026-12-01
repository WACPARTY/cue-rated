create table if not exists public.email_notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event text not null check (event in ('booking_received','payment_proof_received','payment_confirmed')),
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  resend_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (order_id, event)
);

alter table public.email_notifications enable row level security;
revoke all on public.email_notifications from anon, authenticated;
