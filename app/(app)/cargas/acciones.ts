"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { crearClienteServidor } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { registrarAuditoria } from "@/lib/auditoria";
import { calcularSha256 } from "@/lib/cargas/hash";
import { descargarArchivo, procesarCarga, procesarCargaPorId, type ResultadoProceso } from "@/lib/cargas/procesar";
import { esquemaPreparacion, esquemaRegistro, MINUTOS_ATASCADA, rutaStorage, tieneRevision, validarArchivoXlsx } from "@/lib/cargas/validacion";
import { NOMBRE_MES } from "@/lib/parser/texto";
import { log } from "@/lib/log";

export type EstadoSubida = {
  /** `exito`: aceptada o recibida · `rechazo`: el archivo no pasó los checks · `error`: fallo de validación o del sistema */
  tipo: "exito" | "rechazo" | "error" | null;
  mensaje: string | null;
};

export type Preparacion = { ok: true; id: string; ruta: string; token: string } | { ok: false; error: string };

export type EstadoRevision =
  | { estado: "procesando" }
  | { estado: "aceptada" | "rechazada"; tipo: "exito" | "rechazo"; mensaje: string }
  | { estado: "error"; mensaje: string };

function falla(mensaje: string): EstadoSubida {
  return { tipo: "error", mensaje };
}

type Autorizacion = { ok: true; usuarioId: string } | { ok: false; error: string };

/** Sesión + permiso de carga sobre la empresa (admin o contador asignado). */
async function autorizarCarga(empresaId: string): Promise<Autorizacion> {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión e intenta de nuevo." };

  const admin = crearClienteAdmin();
  const { data: puede, error } = await admin.rpc("puede_cargar", { p_usuario: user.id, p_empresa: empresaId });
  if (error || puede !== true) return { ok: false, error: "No tienes permiso para cargar archivos de esta empresa." };
  return { ok: true, usuarioId: user.id };
}

/**
 * Paso 1: valida los datos del formulario y emite una URL firmada para que el
 * navegador suba el .xlsx directo a Storage (el archivo no pasa por el servidor
 * de la aplicación, que en Vercel limita el cuerpo a 4,5 MB).
 */
export async function prepararCarga(datos: unknown): Promise<Preparacion> {
  const campos = esquemaPreparacion.safeParse(datos);
  if (!campos.success) return { ok: false, error: campos.error.issues[0]?.message ?? "Revisa los datos del formulario." };
  const { empresa_id, tipo_archivo, periodo, nombre_archivo, tamano } = campos.data;

  const validacion = validarArchivoXlsx({ nombre: nombre_archivo, tamano });
  if (!validacion.ok) return { ok: false, error: validacion.error };
  if (!tieneRevision(tipo_archivo)) {
    return { ok: false, error: "Este tipo de archivo todavía no se puede cargar: su revisión automática está en construcción." };
  }

  const auth = await autorizarCarga(empresa_id);
  if (!auth.ok) return { ok: false, error: auth.error };

  const admin = crearClienteAdmin();
  const { data: tipo } = await admin.from("tipos_archivo").select("codigo").eq("codigo", tipo_archivo).maybeSingle();
  if (!tipo) return { ok: false, error: "El tipo de archivo elegido no existe. Recarga la página e intenta de nuevo." };

  const id = randomUUID();
  const ruta = rutaStorage(empresa_id, periodo, id);
  const { data: firma, error } = await admin.storage.from("cargas").createSignedUploadUrl(ruta);
  if (error || !firma) {
    log.error("cargas.firmar", { paso: "cargas.firmar", empresa_id, mensaje: error?.message ?? null });
    return { ok: false, error: "No se pudo preparar la subida. Intenta de nuevo en un momento." };
  }
  return { ok: true, id, ruta, token: firma.token };
}

/**
 * Paso 2: el archivo ya está en Storage. Se descarga, se calcula el hash, se registra
 * la carga (versión asignada en la base) y la revisión corre después de responder.
 */
export async function registrarCarga(datos: unknown): Promise<EstadoSubida> {
  const campos = esquemaRegistro.safeParse(datos);
  if (!campos.success) return falla(campos.error.issues[0]?.message ?? "Revisa los datos del formulario.");
  const { id, empresa_id, tipo_archivo, periodo, caracter, nombre_archivo } = campos.data;
  if (!tieneRevision(tipo_archivo)) return falla("Este tipo de archivo todavía no se puede cargar.");

  const auth = await autorizarCarga(empresa_id);
  if (!auth.ok) return falla(auth.error);

  const admin = crearClienteAdmin();
  const ruta = rutaStorage(empresa_id, periodo, id);
  const descarga = await descargarArchivo(admin, ruta);
  if (!descarga.ok) {
    await admin.storage.from("cargas").remove([ruta]);
    return falla(descarga.error);
  }
  const contenido = descarga.contenido;
  const hash = calcularSha256(contenido);

  const { data: version, error: errorRegistro } = await admin.rpc("registrar_carga", {
    p_id: id,
    p_empresa: empresa_id,
    p_tipo: tipo_archivo,
    p_periodo: periodo,
    p_caracter: caracter,
    p_nombre: nombre_archivo,
    p_ruta: ruta,
    p_hash: hash,
    p_usuario: auth.usuarioId,
  });
  if (errorRegistro || version === null) {
    log.error("cargas.registrar", { paso: "cargas.registrar", carga_id: id, empresa_id, codigo: errorRegistro?.code ?? null });
    await admin.storage.from("cargas").remove([ruta]);
    return falla("No se pudo registrar la carga. Intenta de nuevo en un momento.");
  }

  await registrarAuditoria({
    usuarioId: auth.usuarioId,
    accion: "subir_carga",
    entidad: "cargas",
    entidadId: id,
    detalle: { empresa_id, tipo_archivo, periodo, version, caracter, tamano_bytes: contenido.byteLength },
  });

  // La revisión corre después de enviar la respuesta; el formulario consulta el estado.
  after(async () => {
    const resultado = await procesarCarga(admin, { id, empresa_id, tipo_archivo, periodo }, contenido);
    await auditarProceso(auth.usuarioId, id, resultado);
  });

  revalidatePath("/cargas");
  return { tipo: "exito", mensaje: `Archivo recibido como versión ${version}. Revisándolo…` };
}

async function auditarProceso(usuarioId: string | null, cargaId: string, resultado: ResultadoProceso) {
  await registrarAuditoria({
    usuarioId,
    accion: "procesar_carga",
    entidad: "cargas",
    entidadId: cargaId,
    detalle:
      resultado.estado === "aceptada"
        ? { estado: "aceptada", hechos: resultado.hechos, kpis: resultado.kpis, avisos: resultado.avisos }
        : resultado.estado === "rechazada"
          ? { estado: "rechazada" }
          : { estado: "error", mensaje: resultado.mensaje },
  });
}

/** Estado de la revisión de una carga, para que el formulario lo consulte hasta que termine. */
export async function consultarEstadoCarga(cargaId: string): Promise<EstadoRevision> {
  const supabase = await crearClienteServidor();
  // Con la sesión del usuario: RLS decide si puede ver la carga.
  const { data: carga } = await supabase
    .from("cargas")
    .select("id, empresa_id, periodo, estado, version, motivo_rechazo, resultado_checks")
    .eq("id", cargaId)
    .maybeSingle();
  if (!carga) return { estado: "error", mensaje: "No se encontró la carga." };
  if (carga.estado === "procesando") return { estado: "procesando" };
  if (carga.estado === "rechazada") {
    return { estado: "rechazada", tipo: "rechazo", mensaje: `Archivo rechazado. ${carga.motivo_rechazo ?? ""}`.trim() };
  }

  const admin = crearClienteAdmin();
  const [{ count: hechos }, { data: kpis }, { data: ultimo }] = await Promise.all([
    admin.from("hechos_financieros").select("id", { count: "exact", head: true }).eq("carga_id", carga.id),
    admin.from("kpi_resultados").select("estado").eq("empresa_id", carga.empresa_id).eq("periodo", carga.periodo),
    admin.from("hechos_financieros").select("periodo").eq("carga_id", carga.id).eq("seccion", "ingresos").order("periodo", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const avisos = Array.isArray(carga.resultado_checks)
    ? carga.resultado_checks.filter((c) => c && typeof c === "object" && !Array.isArray(c) && (c as { nivel?: unknown }).nivel === "aviso").length
    : 0;
  const mes = ultimo ? NOMBRE_MES[Number(ultimo.periodo.slice(5, 7))] : null;
  const totalKpi = kpis?.length ?? 0;
  const nd = kpis?.filter((k) => k.estado === "nd").length ?? 0;

  const partes = [`Archivo aceptado: ${(hechos ?? 0).toLocaleString("es-CO")} valores registrados${mes ? `, datos hasta ${mes}` : ""}.`];
  if (carga.version > 1) partes.push(`Reemplaza a la versión ${carga.version - 1}.`);
  if (totalKpi > 0) partes.push(`KPI calculados: ${totalKpi}${nd > 0 ? ` (${nd} en N/D por datos faltantes)` : ""}.`);
  if (avisos > 0) partes.push(`Hay ${avisos} ${avisos === 1 ? "aviso" : "avisos"} en el historial.`);
  return { estado: "aceptada", tipo: "exito", mensaje: partes.join(" ") };
}

/**
 * Reintenta la revisión de una carga que quedó en `procesando` más tiempo del normal
 * (p. ej. el servidor se reinició a mitad del proceso). Corre en línea y devuelve el resultado.
 */
export async function reintentarRevision(cargaId: string): Promise<EstadoSubida> {
  const admin = crearClienteAdmin();
  const { data: carga } = await admin.from("cargas").select("id, empresa_id, estado, subido_en").eq("id", cargaId).maybeSingle();
  if (!carga) return falla("No se encontró la carga.");

  const auth = await autorizarCarga(carga.empresa_id);
  if (!auth.ok) return falla(auth.error);
  if (carga.estado !== "procesando") return falla("Esta carga ya fue revisada.");
  const minutos = (Date.now() - new Date(carga.subido_en).getTime()) / 60_000;
  if (minutos < MINUTOS_ATASCADA) return falla(`La revisión todavía está en curso. Espera ${MINUTOS_ATASCADA} minutos antes de reintentar.`);

  const resultado = await procesarCargaPorId(admin, cargaId);
  await auditarProceso(auth.usuarioId, cargaId, resultado);
  revalidatePath("/cargas");

  switch (resultado.estado) {
    case "aceptada":
      return { tipo: "exito", mensaje: `Archivo aceptado: ${resultado.hechos.toLocaleString("es-CO")} valores registrados.` };
    case "rechazada":
      return { tipo: "rechazo", mensaje: `Archivo rechazado. ${resultado.motivo}` };
    case "error":
      return falla(resultado.mensaje);
  }
}
