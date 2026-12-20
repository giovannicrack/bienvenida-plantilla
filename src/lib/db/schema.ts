// Esquema de la base. Es la FUENTE DE VERDAD: `npm run schema:export` lo copia a
// supabase/schema.sql (y un test verifica que estén sincronizados).
// Es idempotente: la app lo aplica sola en el primer request si hace falta.
// Todas las tablas llevan el prefijo recibida_ para poder convivir con otros
// proyectos dentro del mismo Postgres de Supabase.

export const SCHEMA_VERSION = "2027-03-09.2";

export const SCHEMA_SQL = `-- ============================================================================
-- Recibida: esquema de base de datos (Postgres / Supabase)
-- Generado desde src/lib/db/schema.ts. Es idempotente: se puede correr N veces.
-- ============================================================================
select pg_advisory_xact_lock(727274);

create table if not exists recibida_kv (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists recibida_guests (
  id uuid primary key default gen_random_uuid(),
  first_name text not null,
  last_name text,
  display_name text not null,
  contact text,
  rsvp text check (rsvp in ('yes', 'maybe', 'no')),
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index if not exists recibida_guests_login_idx on recibida_guests (lower(first_name), contact);
-- Aprobación del admin: los que ya estaban quedan aprobados; los nuevos entran
-- como 'pending' (lo decide la app según el ajuste requireApproval).
alter table recibida_guests add column if not exists status text not null default 'approved';
alter table recibida_guests add column if not exists reviewed_at timestamptz;
do $chk$ begin
  alter table recibida_guests add constraint recibida_guests_status_chk check (status in ('pending', 'approved', 'rejected'));
exception when duplicate_object then null;
end $chk$;
create index if not exists recibida_guests_status_idx on recibida_guests (status);

create table if not exists recibida_quiz_attempts (
  guest_id uuid primary key references recibida_guests(id) on delete cascade,
  current_index int not null default 0,
  question_started_at timestamptz,
  score int not null default 0,
  correct_count int not null default 0,
  answers jsonb not null default '[]'::jsonb,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists recibida_prediction_items (
  id text primary key,
  question text not null,
  options jsonb not null,
  points int not null default 100,
  sort int not null default 0,
  status text not null default 'open' check (status in ('open', 'closed', 'resolved')),
  correct_option text,
  created_at timestamptz not null default now()
);

create table if not exists recibida_prediction_votes (
  item_id text not null references recibida_prediction_items(id) on delete cascade,
  guest_id uuid not null references recibida_guests(id) on delete cascade,
  option_id text not null,
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (item_id, guest_id)
);

create table if not exists recibida_wall_messages (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null unique references recibida_guests(id) on delete cascade,
  text text not null,
  emoji text,
  photo text,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists recibida_api_usage (
  period text primary key,
  count int not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists recibida_api_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  channel text not null,
  provider text not null,
  ok boolean not null,
  calls int not null default 0,
  duration_ms int,
  message text
);
create index if not exists recibida_api_log_at_idx on recibida_api_log (at desc);

create table if not exists recibida_locks (
  name text primary key,
  holder text not null,
  expires_at timestamptz not null
);

create table if not exists recibida_rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

-- Row Level Security activado y SIN políticas: la API pública de Supabase
-- (anon key / PostgREST) no puede leer ni escribir nada. La app se conecta
-- directo a Postgres con el usuario dueño de las tablas.
create table if not exists recibida_bingo_cards (
  guest_id uuid primary key references recibida_guests(id) on delete cascade,
  words jsonb not null,
  marked jsonb not null default '[]'::jsonb,
  line_at timestamptz,
  full_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table recibida_kv enable row level security;
alter table recibida_bingo_cards enable row level security;
alter table recibida_guests enable row level security;
alter table recibida_quiz_attempts enable row level security;
alter table recibida_prediction_items enable row level security;
alter table recibida_prediction_votes enable row level security;
alter table recibida_wall_messages enable row level security;
alter table recibida_api_usage enable row level security;
alter table recibida_api_log enable row level security;
alter table recibida_locks enable row level security;
alter table recibida_rate_limits enable row level security;

-- Lock con expiración (single-flight). Devuelve true si lo tomó.
create or replace function recibida_try_lock(p_name text, p_holder text, p_ttl_ms int)
returns boolean language plpgsql as $fn$
declare got text;
begin
  insert into recibida_locks (name, holder, expires_at)
  values (p_name, p_holder, clock_timestamp() + make_interval(secs => p_ttl_ms / 1000.0))
  on conflict (name) do update
    set holder = excluded.holder, expires_at = excluded.expires_at
    where recibida_locks.expires_at < clock_timestamp()
  returning holder into got;
  return got is not distinct from p_holder;
end
$fn$;

create or replace function recibida_release_lock(p_name text, p_holder text)
returns void language sql as $fn$
  delete from recibida_locks where name = p_name and holder = p_holder;
$fn$;

-- Reserva atómica de cupo: incrementa sólo si NO se pasa de ningún tope.
create or replace function recibida_reserve_quota(p_day text, p_month text, p_n int, p_daily_cap int, p_monthly_cap int)
returns jsonb language plpgsql as $fn$
declare d int; m int;
begin
  insert into recibida_api_usage (period, count) values ('d:' || p_day, 0) on conflict do nothing;
  insert into recibida_api_usage (period, count) values ('m:' || p_month, 0) on conflict do nothing;
  select count into d from recibida_api_usage where period = 'd:' || p_day for update;
  select count into m from recibida_api_usage where period = 'm:' || p_month for update;
  if d + p_n > p_daily_cap or m + p_n > p_monthly_cap then
    return jsonb_build_object('ok', false, 'day', d, 'month', m);
  end if;
  update recibida_api_usage set count = count + p_n, updated_at = now()
    where period in ('d:' || p_day, 'm:' || p_month);
  return jsonb_build_object('ok', true, 'day', d + p_n, 'month', m + p_n);
end
$fn$;

-- Rate limit de ventana fija. Devuelve true si el pedido está permitido.
create or replace function recibida_rate_hit(p_key text, p_window_ms int, p_max int)
returns boolean language plpgsql as $fn$
declare c int;
begin
  insert into recibida_rate_limits (key, window_start, count)
  values (p_key, clock_timestamp(), 1)
  on conflict (key) do update set
    count = case when recibida_rate_limits.window_start < clock_timestamp() - make_interval(secs => p_window_ms / 1000.0)
                 then 1 else recibida_rate_limits.count + 1 end,
    window_start = case when recibida_rate_limits.window_start < clock_timestamp() - make_interval(secs => p_window_ms / 1000.0)
                 then clock_timestamp() else recibida_rate_limits.window_start end
  returning count into c;
  return c <= p_max;
end
$fn$;

insert into recibida_kv (key, value) values ('schema_version', '"${SCHEMA_VERSION}"'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();
`;
