-- ============================================================================
-- Usuario y esquema AISLADOS para la recibida dentro de un proyecto Supabase
-- existente (por ejemplo, si el plan gratis ya no te deja crear otro proyecto).
--
-- Correr como `postgres` (SQL Editor del dashboard). Reemplazá CAMBIAR_PASSWORD.
-- El usuario recibida_app sólo puede tocar su propio esquema `recibida`:
-- no ve ni modifica las tablas de la otra app.
--
-- Después, DATABASE_URL (Transaction pooler, puerto 6543) queda así:
--   postgresql://recibida_app.<REF_DEL_PROYECTO>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:6543/postgres
-- Las tablas se crean solas en el primer request (o corré schema.sql conectado
-- como recibida_app).
-- ============================================================================

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'recibida_app') then
    create role recibida_app login password 'CAMBIAR_PASSWORD';
  end if;
end $$;

grant recibida_app to postgres;
create schema if not exists recibida authorization recibida_app;
revoke all on schema recibida from public;

-- Todo lo que hace la app (sin prefijo de esquema) cae en `recibida`.
alter role recibida_app set search_path = recibida;

-- Nada se puede colgar: tope por consulta, por espera de lock y por transacción abierta.
alter role recibida_app set statement_timeout = '10s';
alter role recibida_app set lock_timeout = '4s';
alter role recibida_app set idle_in_transaction_session_timeout = '20s';

-- Para borrar TODO lo de la recibida más adelante (después del evento + recuerdo):
--   drop schema recibida cascade;
--   drop role recibida_app;
