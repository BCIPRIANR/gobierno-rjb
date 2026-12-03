import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/tipos";
import { parsearInformesMulti } from "@/lib/parser/informes-multi";
import { evaluarInformesMulti } from "@/lib/checks/informes-multi";
import { parsearProveedores } from "@/lib/parser/proveedores";
import { evaluarProveedores } from "@/lib/checks/proveedores";
import type { Evaluacion, ResultadoCheck } from "@/lib/checks/tipos";
import { calcularYGuardarKpis } from "@/lib/kpi/guardar";
import { avisarResultadoCarga } from "@/lib/notificaciones/eventos";
import { generarInformeJunta } from "@/lib/informes/generar";
import { calcularSha256 } from "./hash";
import { esFirmaXlsx, LIMITE_BYTES, MINUTOS_ATASCADA, tieneRevision } from "./validacion";
import { log, mensajeDe, registrarFallo } from "@/lib/log";

type Admin = SupabaseClient<Database>;

export type CargaAProcesar = {
  id: string;
  empresa_id: string;
  tipo_archivo: string;
  /** `YYYY-MM-01` */
  periodo: string;
};

export type ResultadoProceso =
  | { estado: "aceptada"; hechos: number; avisos: number; ultimoMes: number | null; kpis: number; kpisNd: number; avisoKpi: string | null }
  | { estado: "rechazada"; motivo: string }
  | { estado: "error"; mensaje: string };

/** Fila que recibe `aceptar_carga` (jsonb). El periodo ya viene resuelto. */
type FilaHecho = {
  periodo: string;
  seccion: string;
  concepto: string;
  nit: string | null;
  razon_social: string | null;
  valor: number;
  unidad: string;
  hoja_origen: string;
  fila_origen: number;
  columna_origen: string;
};

type Preparacion =
  | { estado: "rechazada"; motivo: string; checks: ResultadoCheck[] }
  | { estado: "lista"; filas: FilaHecho[]; evaluacion: Evaluacion; tipoTercero: "otro" | "proveedor" };

/**
 * Corre el parser y los checks sobre el contenido del archivo y deja la carga en
 * `aceptada` (con sus hechos, en una sola transacción) o `rechazada` (con motivo).
 * KPI, avisos e informe son efectos posteriores: no revierten la aceptación.
 */
export async function procesarCarga(admin: Admin, carga: CargaAProcesar, contenido: Uint8Array): Promise<ResultadoProceso> {
  const prep = await preparar(admin, carga, contenido);
  if (prep.estado === "rechazada") {
    await rechazar(admin, carga.id, prep.motivo, prep.checks);
    await avisarResultadoCarga(admin, carga.id);
    return { estado: "rechazada", motivo: prep.motivo };
  }

  // Aceptación atómica: hechos + terceros + vigencia + estado, o nada.
  const { data: insertados, error } = await admin.rpc("aceptar_carga", {
    p_carga: carga.id,
    p_hechos: prep.filas as unknown as Json,
    p_checks: prep.evaluacion.checks as unknown as Json,
    p_tipo_tercero: prep.tipoTercero,
  });
  if (error) {
    log.error("cargas.aceptar", { paso: "cargas.aceptar", carga_id: carga.id, empresa_id: carga.empresa_id, codigo: error.code, mensaje: error.message });
    return { estado: "error", mensaje: "No se pudieron guardar los datos del archivo. Intenta de nuevo en un momento." };
  }

  // Efectos posteriores (reintentables). Solo el informe mensual alimenta KPI e informe.
  let kpi: Awaited<ReturnType<typeof calcularYGuardarKpis>> = { ok: true, resultados: 0, nd: 0 };
  if (carga.tipo_archivo === "INFORME_MENSUAL") {
    kpi = await calcularYGuardarKpis(admin, { id: carga.id, empresa_id: carga.empresa_id });
    if (!kpi.ok) {
      await registrarFallo("cargas.kpi", { paso: "cargas.kpi", carga_id: carga.id, empresa_id: carga.empresa_id, periodo: carga.periodo, mensaje: kpi.mensaje });
    }
  }
  await avisarResultadoCarga(admin, carga.id);
  if (carga.tipo_archivo === "INFORME_MENSUAL" && kpi.ok) {
    try {
      await generarInformeJunta(admin, { empresaId: carga.empresa_id, periodo: carga.periodo, generadoPor: null, avisar: true });
    } catch (e) {
      await registrarFallo("cargas.informe", { paso: "cargas.informe", carga_id: carga.id, empresa_id: carga.empresa_id, periodo: carga.periodo, mensaje: mensajeDe(e) });
    }
  }

  return {
    estado: "aceptada",
    hechos: insertados ?? prep.filas.length,
    avisos: prep.evaluacion.checks.filter((c) => c.nivel === "aviso").length,
    ultimoMes: prep.evaluacion.ultimoMesDatos,
    kpis: kpi.ok ? kpi.resultados : 0,
    kpisNd: kpi.ok ? kpi.nd : 0,
    avisoKpi: kpi.ok ? null : kpi.mensaje,
  };
}

/** Parser + checks por tipo de archivo. Puro salvo la lectura del nombre de la empresa. */
async function preparar(admin: Admin, carga: CargaAProcesar, contenido: Uint8Array): Promise<Preparacion> {
  if (!tieneRevision(carga.tipo_archivo)) {
    const motivo = "Este tipo de archivo todavía no tiene revisión automática. Espera a que esté disponible en el portal.";
    return { estado: "rechazada", motivo, checks: [{ codigo: "sin_revision", ok: false, nivel: "error", mensaje: motivo }] };
  }

  if (carga.tipo_archivo === "PAGOS_PROVEEDOR") {
    const { data: empresa } = await admin.from("empresas").select("nombre").eq("id", carga.empresa_id).maybeSingle();
    let parser;
    try {
      parser = parsearProveedores(contenido);
    } catch (e) {
      return ilegible(e);
    }
    const evaluacion = evaluarProveedores(parser, carga.periodo, empresa?.nombre ?? "");
    if (evaluacion.estado === "rechazada") {
      return { estado: "rechazada", motivo: evaluacion.motivoRechazo ?? "Rechazada por los controles automáticos.", checks: evaluacion.checks };
    }
    const filas = parser.hechos.map((h) => ({
      periodo: h.periodo,
      seccion: h.seccion,
      concepto: h.concepto,
      nit: h.nit,
      razon_social: h.nit ? h.concepto : null,
      valor: h.valor,
      unidad: h.unidad,
      hoja_origen: h.hoja_origen,
      fila_origen: h.fila_origen,
      columna_origen: h.columna_origen,
    }));
    return { estado: "lista", filas, evaluacion, tipoTercero: "proveedor" };
  }

  // INFORME_MENSUAL
  let parser;
  try {
    parser = parsearInformesMulti(contenido);
  } catch (e) {
    return ilegible(e);
  }
  const evaluacion = evaluarInformesMulti(parser, carga.periodo);
  if (evaluacion.estado === "rechazada") {
    return { estado: "rechazada", motivo: evaluacion.motivoRechazo ?? "Rechazada por los controles automáticos.", checks: evaluacion.checks };
  }
  const anio = carga.periodo.slice(0, 4);
  const filas = parser.hechos.map((h) => ({
    periodo: `${anio}-${String(h.mes).padStart(2, "0")}-01`,
    seccion: h.seccion,
    concepto: h.concepto,
    nit: h.nit,
    razon_social: h.nit ? h.concepto : null,
    valor: h.valor,
    unidad: h.unidad,
    hoja_origen: h.hoja_origen,
    fila_origen: h.fila_origen,
    columna_origen: h.columna_origen,
  }));
  return { estado: "lista", filas, evaluacion, tipoTercero: "otro" };
}

function ilegible(e: unknown): Preparacion {
  const motivo = `No se pudo leer el archivo como libro de Excel (${e instanceof Error ? e.message : "error desconocido"}). Guárdalo de nuevo como .xlsx e intenta otra vez.`;
  return { estado: "rechazada", motivo, checks: [{ codigo: "archivo_legible", ok: false, nivel: "error", mensaje: motivo }] };
}

async function rechazar(admin: Admin, cargaId: string, motivo: string, checks: ResultadoCheck[]) {
  const { error } = await admin
    .from("cargas")
    .update({ estado: "rechazada", motivo_rechazo: motivo, resultado_checks: checks, vigente: false })
    .eq("id", cargaId);
  if (error) log.error("cargas.rechazar", { paso: "cargas.rechazar", carga_id: cargaId, codigo: error.code });
}

/**
 * Descarga el archivo original desde Storage, comprueba que sea el mismo que se
 * registró (hash SHA-256) y lo procesa. Es el camino del reproceso: cron, reintento
 * del contador o cualquier carga que quedó en `procesando`.
 */
export async function procesarCargaPorId(admin: Admin, cargaId: string): Promise<ResultadoProceso> {
  const { data: carga, error } = await admin
    .from("cargas")
    .select("id, empresa_id, tipo_archivo, periodo, estado, storage_path, hash_sha256")
    .eq("id", cargaId)
    .maybeSingle();
  if (error || !carga) {
    return { estado: "error", mensaje: "La carga no existe." };
  }
  if (carga.estado !== "procesando") {
    return { estado: "error", mensaje: "La carga ya fue revisada." };
  }

  const descarga = await descargarArchivo(admin, carga.storage_path);
  if (!descarga.ok) {
    await rechazar(admin, carga.id, descarga.error, [{ codigo: "archivo_legible", ok: false, nivel: "error", mensaje: descarga.error }]);
    return { estado: "rechazada", motivo: descarga.error };
  }
  if (calcularSha256(descarga.contenido) !== carga.hash_sha256) {
    const motivo = "El archivo guardado no coincide con el que se registró (hash distinto). Súbelo de nuevo.";
    await rechazar(admin, carga.id, motivo, [{ codigo: "archivo_integro", ok: false, nivel: "error", mensaje: motivo }]);
    return { estado: "rechazada", motivo };
  }

  return procesarCarga(admin, { id: carga.id, empresa_id: carga.empresa_id, tipo_archivo: carga.tipo_archivo, periodo: carga.periodo }, descarga.contenido);
}

/** Lee el objeto del bucket `cargas` y valida tamaño y firma ZIP del .xlsx. */
export async function descargarArchivo(admin: Admin, ruta: string): Promise<{ ok: true; contenido: Uint8Array } | { ok: false; error: string }> {
  const { data, error } = await admin.storage.from("cargas").download(ruta);
  if (error || !data) {
    return { ok: false, error: "No se encontró el archivo subido. Intenta cargarlo de nuevo." };
  }
  const contenido = new Uint8Array(await data.arrayBuffer());
  if (contenido.byteLength === 0 || contenido.byteLength > LIMITE_BYTES) {
    return { ok: false, error: "El archivo está vacío o supera los 20 MB." };
  }
  if (!esFirmaXlsx(contenido)) {
    return { ok: false, error: "El archivo no es un libro .xlsx válido. Guárdalo desde Excel como .xlsx e intenta de nuevo." };
  }
  return { ok: true, contenido };
}

export type ResumenReproceso = { revisadas: number; aceptadas: number; rechazadas: number; errores: number };

/**
 * Reprocesa las cargas que llevan más de `minutos` en `procesando` (p. ej. porque el
 * servidor se reinició a mitad del proceso). Lo llama el cron diario.
 */
export async function reprocesarAtascadas(admin: Admin, minutos = MINUTOS_ATASCADA, ahora = new Date()): Promise<ResumenReproceso> {
  const limite = new Date(ahora.getTime() - minutos * 60_000).toISOString();
  const { data: atascadas } = await admin
    .from("cargas")
    .select("id")
    .eq("estado", "procesando")
    .lt("subido_en", limite)
    .order("subido_en")
    .limit(20);

  const resumen: ResumenReproceso = { revisadas: 0, aceptadas: 0, rechazadas: 0, errores: 0 };
  for (const c of atascadas ?? []) {
    resumen.revisadas += 1;
    const r = await procesarCargaPorId(admin, c.id);
    if (r.estado === "aceptada") resumen.aceptadas += 1;
    else if (r.estado === "rechazada") resumen.rechazadas += 1;
    else resumen.errores += 1;
  }
  return resumen;
}
