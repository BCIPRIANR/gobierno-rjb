-- =====================================================================
-- Cargas: registro y aceptación en una sola transacción (auditoría H1, H2, H4)
--
-- - registrar_carga: asigna el número de versión dentro de la base (bloqueo por
--   empresa/tipo/periodo) e inserta la fila en estado 'procesando'.
-- - aceptar_carga: borra hechos previos de la carga (idempotente), crea los terceros
--   que falten, inserta los hechos, retira la vigencia de las versiones anteriores y
--   marca la carga como aceptada. Si algo falla, nada queda a medias.
-- - El bucket limita tamaño y tipo: el navegador sube directo a Storage con URL firmada.
-- =====================================================================

create or replace function registrar_carga(
  p_id       uuid,
  p_empresa  uuid,
  p_tipo     text,
  p_periodo  date,
  p_caracter caracter_carga,
  p_nombre   text,
  p_ruta     text,
  p_hash     text,
  p_usuario  uuid
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_version int;
begin
  -- Dos subidas simultáneas de la misma empresa/tipo/periodo esperan su turno.
  perform pg_advisory_xact_lock(hashtext(p_empresa::text || '|' || p_tipo || '|' || p_periodo::text));

  select coalesce(max(version), 0) + 1 into v_version
  from cargas
  where empresa_id = p_empresa and tipo_archivo = p_tipo and periodo = p_periodo;

  insert into cargas (id, empresa_id, tipo_archivo, periodo, version, vigente, estado, caracter,
                      nombre_archivo, storage_path, hash_sha256, subido_por)
  values (p_id, p_empresa, p_tipo, p_periodo, v_version, true, 'procesando', p_caracter,
          p_nombre, p_ruta, p_hash, p_usuario);

  return v_version;
end $$;

create or replace function aceptar_carga(
  p_carga        uuid,
  p_hechos       jsonb,
  p_checks       jsonb,
  p_tipo_tercero text default 'otro'
) returns int
language plpgsql security definer set search_path = public as $$
declare
  c cargas%rowtype;
  n int;
begin
  select * into c from cargas where id = p_carga for update;
  if not found then
    raise exception 'La carga % no existe', p_carga using errcode = 'P0002';
  end if;
  if c.estado = 'rechazada' then
    raise exception 'La carga % está rechazada y no se puede aceptar', p_carga using errcode = 'P0001';
  end if;

  -- Reproceso idempotente: lo que hubiera quedado a medias se reemplaza.
  delete from hechos_financieros where carga_id = p_carga;

  -- Terceros por NIT (solo dígitos). El analista afina el tipo después.
  insert into terceros (nit, razon_social, tipo)
  select distinct on (h.nit) h.nit, coalesce(h.razon_social, h.nit), p_tipo_tercero
  from jsonb_to_recordset(p_hechos) as h(nit text, razon_social text)
  where h.nit is not null
  order by h.nit
  on conflict (nit) do nothing;

  insert into hechos_financieros (carga_id, empresa_id, periodo, seccion, concepto, tercero_id, valor,
                                  unidad, hoja_origen, fila_origen, columna_origen)
  select p_carga, c.empresa_id, h.periodo, h.seccion, h.concepto, t.id, h.valor,
         h.unidad, h.hoja_origen, h.fila_origen, h.columna_origen
  from jsonb_to_recordset(p_hechos) as h(
         periodo date, seccion text, concepto text, nit text, valor numeric, unidad text,
         hoja_origen text, fila_origen int, columna_origen text)
  left join terceros t on t.nit = h.nit;
  get diagnostics n = row_count;

  -- Solo una carga aceptada y vigente por empresa/tipo/periodo (índice cargas_una_vigente).
  update cargas set vigente = false
  where empresa_id = c.empresa_id and tipo_archivo = c.tipo_archivo and periodo = c.periodo
    and id <> p_carga and vigente;

  update cargas
  set estado = 'aceptada', vigente = true, resultado_checks = p_checks, motivo_rechazo = null
  where id = p_carga;

  return n;
end $$;

-- Solo el servidor (service_role) puede llamarlas.
revoke execute on function registrar_carga(uuid, uuid, text, date, caracter_carga, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function aceptar_carga(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function registrar_carga(uuid, uuid, text, date, caracter_carga, text, text, text, uuid) to service_role;
grant execute on function aceptar_carga(uuid, jsonb, jsonb, text) to service_role;

-- Límites del bucket: el archivo ya no pasa por el servidor de la aplicación.
update storage.buckets
set file_size_limit = 20 * 1024 * 1024,
    allowed_mime_types = array['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
where id = 'cargas';
