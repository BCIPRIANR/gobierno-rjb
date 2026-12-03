-- =====================================================================
-- Carpetas de análisis del chat ("Mis carpetas de análisis")
--
-- Cada usuario del chat (founder, admin, gerente) puede crear hasta 3 carpetas con
-- archivos Excel propios (máximo 10 por carpeta, 20 MB cada uno) y pedirle a la IA
-- que los lea. Es la ÚNICA excepción al principio 4 (ver CLAUDE.md): el contenido
-- nunca entra a hechos_financieros ni kpi_resultados y la IA lo etiqueta como dato
-- del usuario no validado por el sistema.
--
-- - RLS: cada usuario ve solo sus carpetas y archivos (también el admin).
-- - Escrituras solo desde el servidor (service_role), tras verificar sesión y rol.
-- - Los límites se hacen cumplir en la base con triggers (bloqueo por usuario /
--   carpeta para dos acciones simultáneas) y además en las Server Actions.
-- - Bucket privado `analisis`, ruta {usuario_id}/{carpeta_id}/{archivo_id}.xlsx.
-- =====================================================================

create table carpetas_analisis (
  id           uuid primary key default gen_random_uuid(),
  usuario_id   uuid not null references perfiles(id) on delete cascade,
  nombre       text not null check (char_length(btrim(nombre)) between 1 and 60),
  creada_en    timestamptz not null default now(),
  eliminada_en timestamptz
);
comment on table carpetas_analisis is
  'Carpetas personales del chat con archivos Excel del usuario. Máximo 3 activas por usuario (trigger).';

-- Nombre único entre carpetas activas del mismo usuario (sin distinguir mayúsculas).
create unique index carpetas_analisis_nombre_unico
  on carpetas_analisis (usuario_id, lower(btrim(nombre)))
  where eliminada_en is null;
create index carpetas_analisis_usuario on carpetas_analisis (usuario_id) where eliminada_en is null;

create table archivos_analisis (
  id             uuid primary key default gen_random_uuid(),
  carpeta_id     uuid not null references carpetas_analisis(id) on delete cascade,
  nombre_archivo text not null check (char_length(nombre_archivo) between 1 and 255),
  ruta_storage   text not null unique,
  hash_sha256    text not null check (hash_sha256 ~ '^[0-9a-f]{64}$'),
  tamano         bigint not null check (tamano > 0 and tamano <= 20 * 1024 * 1024),
  resumen        jsonb not null default '{}'::jsonb,   -- índice por hoja (nombre, filas, columnas, encabezados, muestra)
  subido_en      timestamptz not null default now(),
  eliminado_en   timestamptz
);
comment on table archivos_analisis is
  'Archivos Excel de las carpetas de análisis. Máximo 10 activos por carpeta (trigger). Nunca alimentan hechos_financieros ni kpi_resultados.';
create index archivos_analisis_carpeta on archivos_analisis (carpeta_id) where eliminado_en is null;

-- ---------- Límites: 3 carpetas activas por usuario, 10 archivos activos por carpeta ----------
create or replace function limitar_carpetas_analisis() returns trigger
language plpgsql set search_path = public as $$
declare
  n int;
begin
  if new.eliminada_en is not null then
    return new;   -- eliminar (o dejar eliminada) nunca choca con el límite
  end if;
  -- Dos creaciones simultáneas del mismo usuario esperan su turno.
  perform pg_advisory_xact_lock(hashtext('carpetas_analisis|' || new.usuario_id::text));
  select count(*) into n
  from carpetas_analisis
  where usuario_id = new.usuario_id and eliminada_en is null and id <> new.id;
  if n >= 3 then
    raise exception 'Máximo 3 carpetas activas por usuario' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger carpetas_analisis_maximo
  before insert or update of eliminada_en, usuario_id on carpetas_analisis
  for each row execute function limitar_carpetas_analisis();

create or replace function limitar_archivos_analisis() returns trigger
language plpgsql set search_path = public as $$
declare
  n int;
begin
  if new.eliminado_en is not null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('archivos_analisis|' || new.carpeta_id::text));
  if not exists (select 1 from carpetas_analisis where id = new.carpeta_id and eliminada_en is null) then
    raise exception 'La carpeta no existe o fue eliminada' using errcode = 'check_violation';
  end if;
  select count(*) into n
  from archivos_analisis
  where carpeta_id = new.carpeta_id and eliminado_en is null and id <> new.id;
  if n >= 10 then
    raise exception 'Máximo 10 archivos activos por carpeta' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger archivos_analisis_maximo
  before insert or update of eliminado_en, carpeta_id on archivos_analisis
  for each row execute function limitar_archivos_analisis();

-- Al eliminar una carpeta, sus archivos quedan eliminados también.
create or replace function eliminar_archivos_de_carpeta() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.eliminada_en is not null and old.eliminada_en is null then
    update archivos_analisis set eliminado_en = new.eliminada_en
    where carpeta_id = new.id and eliminado_en is null;
  end if;
  return new;
end $$;

create trigger carpetas_analisis_eliminar_archivos
  after update of eliminada_en on carpetas_analisis
  for each row execute function eliminar_archivos_de_carpeta();

-- ---------- RLS: solo lectura y solo lo propio (el admin tampoco ve carpetas ajenas) ----------
alter table carpetas_analisis enable row level security;
alter table archivos_analisis enable row level security;

create policy leer_carpetas_analisis on carpetas_analisis for select to authenticated
  using (usuario_id = auth.uid());
create policy leer_archivos_analisis on archivos_analisis for select to authenticated
  using (exists (
    select 1 from carpetas_analisis c
    where c.id = archivos_analisis.carpeta_id and c.usuario_id = auth.uid()));

-- ---------- Storage: bucket privado, solo .xlsx y máximo 20 MB ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('analisis', 'analisis', false, 20 * 1024 * 1024,
        array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- El usuario solo puede leer los objetos de su propia carpeta raíz ({usuario_id}/...).
-- La subida va con URL firmada emitida por el servidor; el servidor lee con service_role.
create policy leer_archivos_analisis_storage on storage.objects for select to authenticated
  using (bucket_id = 'analisis' and (storage.foldername(name))[1] = auth.uid()::text);
