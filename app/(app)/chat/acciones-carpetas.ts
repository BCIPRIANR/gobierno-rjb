"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/tipos";
import { crearClienteServidor } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { registrarAuditoria } from "@/lib/auditoria";
import { calcularSha256 } from "@/lib/cargas/hash";
import { indexarLibro } from "@/lib/chat/indice";
import {
  BUCKET_ANALISIS,
  esFirmaXlsx,
  esquemaArchivo,
  esquemaCarpeta,
  esquemaCrearCarpeta,
  esquemaPrepararArchivo,
  esquemaRegistrarArchivo,
  esquemaRenombrarCarpeta,
  LIMITE_BYTES,
  MAX_ARCHIVOS_POR_CARPETA,
  MAX_CARPETAS,
  puedeCrearCarpeta,
  puedeSubirArchivo,
  rutaStorageAnalisis,
  validarArchivoXlsx,
} from "@/lib/chat/validacion";
import { log, mensajeDe } from "@/lib/log";

/**
 * Server Actions de "Mis carpetas de análisis". Patrón de CLAUDE.md › Seguridad:
 * sesión y rol → permiso (la carpeta es del usuario) → escritura con service_role →
 * auditoría. La subida va directo a Storage con URL firmada, igual que en /cargas.
 */

export type Resultado = { ok: true } | { ok: false; error: string };
export type PreparacionArchivo = { ok: true; archivo_id: string; ruta: string; token: string } | { ok: false; error: string };

const ROLES_CHAT = new Set(["founder", "admin", "gerente"]);

type Sesion = { ok: true; supabase: SupabaseClient<Database>; usuarioId: string } | { ok: false; error: string };

/** Sesión válida con un rol que usa el chat. Devuelve el cliente del usuario (RLS). */
async function sesionChat(): Promise<Sesion> {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión e intenta de nuevo." };
  const { data: perfil } = await supabase.from("perfiles").select("rol, activo").eq("id", user.id).maybeSingle();
  if (!perfil || !perfil.activo || !ROLES_CHAT.has(perfil.rol)) return { ok: false, error: "Tu rol no tiene acceso a las carpetas de análisis." };
  return { ok: true, supabase, usuarioId: user.id };
}

/** Carpeta activa del usuario (bajo RLS: si no es suya, no aparece). */
async function carpetaPropia(supabase: SupabaseClient<Database>, carpetaId: string) {
  const { data } = await supabase.from("carpetas_analisis").select("id, nombre").eq("id", carpetaId).is("eliminada_en", null).maybeSingle();
  return data;
}

async function archivosActivos(supabase: SupabaseClient<Database>, carpetaId: string): Promise<{ id: string; ruta_storage: string }[]> {
  const { data } = await supabase.from("archivos_analisis").select("id, ruta_storage").eq("carpeta_id", carpetaId).is("eliminado_en", null);
  return data ?? [];
}

/** Mensajes para los errores que la base puede devolver (unicidad y límites de los triggers). */
function errorDeBase(codigo: string | undefined, contexto: "carpeta" | "archivo"): string {
  if (codigo === "23505") return contexto === "carpeta" ? "Ya tienes una carpeta con ese nombre." : "Este archivo ya está registrado.";
  if (codigo === "23514") {
    return contexto === "carpeta"
      ? `Máximo ${MAX_CARPETAS} carpetas. Elimina una para crear otra.`
      : `Máximo ${MAX_ARCHIVOS_POR_CARPETA} archivos por carpeta. Elimina uno para subir otro.`;
  }
  return "No se pudo guardar el cambio. Intenta de nuevo en un momento.";
}

function primerMensaje(error: { issues: { message: string }[] }, porDefecto: string): string {
  return error.issues[0]?.message ?? porDefecto;
}

// ---------------------------------------------------------------------------
// Carpetas
// ---------------------------------------------------------------------------

export async function crearCarpeta(datos: unknown): Promise<Resultado> {
  const campos = esquemaCrearCarpeta.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Revisa el nombre de la carpeta.") };
  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;

  const { count } = await sesion.supabase.from("carpetas_analisis").select("id", { count: "exact", head: true }).is("eliminada_en", null);
  const cupo = puedeCrearCarpeta(count ?? 0);
  if (!cupo.ok) return cupo;

  const admin = crearClienteAdmin();
  const { data: carpeta, error } = await admin
    .from("carpetas_analisis")
    .insert({ usuario_id: sesion.usuarioId, nombre: campos.data.nombre })
    .select("id")
    .single();
  if (error || !carpeta) {
    log.aviso("carpetas.crear", { paso: "carpetas.crear", codigo: error?.code ?? null });
    return { ok: false, error: errorDeBase(error?.code, "carpeta") };
  }

  await registrarAuditoria({ usuarioId: sesion.usuarioId, accion: "carpeta_analisis", entidad: "carpetas_analisis", entidadId: carpeta.id, detalle: { operacion: "crear_carpeta" } });
  revalidatePath("/chat");
  return { ok: true };
}

export async function renombrarCarpeta(datos: unknown): Promise<Resultado> {
  const campos = esquemaRenombrarCarpeta.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Revisa el nombre de la carpeta.") };
  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;
  const carpeta = await carpetaPropia(sesion.supabase, campos.data.carpeta_id);
  if (!carpeta) return { ok: false, error: "No se encontró la carpeta." };

  const admin = crearClienteAdmin();
  const { error } = await admin.from("carpetas_analisis").update({ nombre: campos.data.nombre }).eq("id", carpeta.id).eq("usuario_id", sesion.usuarioId);
  if (error) {
    log.aviso("carpetas.renombrar", { paso: "carpetas.renombrar", codigo: error.code });
    return { ok: false, error: errorDeBase(error.code, "carpeta") };
  }

  await registrarAuditoria({ usuarioId: sesion.usuarioId, accion: "carpeta_analisis", entidad: "carpetas_analisis", entidadId: carpeta.id, detalle: { operacion: "renombrar_carpeta" } });
  revalidatePath("/chat");
  return { ok: true };
}

/** Soft delete: la carpeta y sus archivos quedan con fecha de eliminación y liberan el cupo. */
export async function eliminarCarpeta(datos: unknown): Promise<Resultado> {
  const campos = esquemaCarpeta.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Carpeta inválida.") };
  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;
  const carpeta = await carpetaPropia(sesion.supabase, campos.data.carpeta_id);
  if (!carpeta) return { ok: false, error: "No se encontró la carpeta." };
  const archivos = await archivosActivos(sesion.supabase, carpeta.id);

  const admin = crearClienteAdmin();
  const { error } = await admin
    .from("carpetas_analisis")
    .update({ eliminada_en: new Date().toISOString() })
    .eq("id", carpeta.id)
    .eq("usuario_id", sesion.usuarioId);
  if (error) {
    log.aviso("carpetas.eliminar", { paso: "carpetas.eliminar", codigo: error.code });
    return { ok: false, error: "No se pudo eliminar la carpeta. Intenta de nuevo en un momento." };
  }
  await retirarObjetos(admin, archivos.map((a) => a.ruta_storage));

  await registrarAuditoria({
    usuarioId: sesion.usuarioId,
    accion: "carpeta_analisis",
    entidad: "carpetas_analisis",
    entidadId: carpeta.id,
    detalle: { operacion: "eliminar_carpeta", archivos: archivos.length },
  });
  revalidatePath("/chat");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------

/**
 * Paso 1: valida nombre, tamaño y cupo de la carpeta y emite la URL firmada para que
 * el navegador suba el .xlsx directo a Storage.
 */
export async function prepararSubidaArchivo(datos: unknown): Promise<PreparacionArchivo> {
  const campos = esquemaPrepararArchivo.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Revisa el archivo.") };
  const validacion = validarArchivoXlsx({ nombre: campos.data.nombre_archivo, tamano: campos.data.tamano });
  if (!validacion.ok) return validacion;

  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;
  const carpeta = await carpetaPropia(sesion.supabase, campos.data.carpeta_id);
  if (!carpeta) return { ok: false, error: "No se encontró la carpeta." };
  const cupo = puedeSubirArchivo((await archivosActivos(sesion.supabase, carpeta.id)).length);
  if (!cupo.ok) return cupo;

  const archivoId = randomUUID();
  const ruta = rutaStorageAnalisis(sesion.usuarioId, carpeta.id, archivoId);
  const admin = crearClienteAdmin();
  const { data: firma, error } = await admin.storage.from(BUCKET_ANALISIS).createSignedUploadUrl(ruta);
  if (error || !firma) {
    log.error("carpetas.firmar", { paso: "carpetas.firmar", mensaje: error?.message ?? null });
    return { ok: false, error: "No se pudo preparar la subida. Intenta de nuevo en un momento." };
  }
  return { ok: true, archivo_id: archivoId, ruta, token: firma.token };
}

/**
 * Paso 2: el archivo ya está en Storage. Se descarga, se valida que sea un .xlsx, se
 * calcula el hash, se arma el índice por hoja y se registra. Si algo falla, el objeto
 * se retira de Storage para no dejar archivos huérfanos.
 */
export async function registrarArchivo(datos: unknown): Promise<Resultado> {
  const campos = esquemaRegistrarArchivo.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Revisa el archivo.") };
  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;
  const carpeta = await carpetaPropia(sesion.supabase, campos.data.carpeta_id);
  if (!carpeta) return { ok: false, error: "No se encontró la carpeta." };

  // La ruta se deriva de la sesión: nadie puede registrar un objeto de otro usuario.
  const ruta = rutaStorageAnalisis(sesion.usuarioId, carpeta.id, campos.data.archivo_id);
  const admin = crearClienteAdmin();
  const descarga = await descargarDeAnalisis(admin, ruta);
  if (!descarga.ok) {
    await retirarObjetos(admin, [ruta]);
    return descarga;
  }

  let resumen;
  try {
    resumen = indexarLibro(descarga.contenido);
  } catch (e) {
    log.aviso("carpetas.indexar", { paso: "carpetas.indexar", mensaje: mensajeDe(e) });
    await retirarObjetos(admin, [ruta]);
    return { ok: false, error: "No se pudo leer el libro. Ábrelo en Excel, guárdalo de nuevo como .xlsx e intenta otra vez." };
  }
  if (resumen.hojas.length === 0) {
    await retirarObjetos(admin, [ruta]);
    return { ok: false, error: "El libro no tiene hojas con datos." };
  }

  const { error } = await admin.from("archivos_analisis").insert({
    id: campos.data.archivo_id,
    carpeta_id: carpeta.id,
    nombre_archivo: campos.data.nombre_archivo,
    ruta_storage: ruta,
    hash_sha256: calcularSha256(descarga.contenido),
    tamano: descarga.contenido.byteLength,
    resumen: resumen as unknown as NonNullable<Json>,
  });
  if (error) {
    log.aviso("carpetas.registrar", { paso: "carpetas.registrar", codigo: error.code });
    await retirarObjetos(admin, [ruta]);
    return { ok: false, error: errorDeBase(error.code, "archivo") };
  }

  await registrarAuditoria({
    usuarioId: sesion.usuarioId,
    accion: "carpeta_analisis",
    entidad: "archivos_analisis",
    entidadId: campos.data.archivo_id,
    detalle: { operacion: "subir_archivo", carpeta_id: carpeta.id, tamano_bytes: descarga.contenido.byteLength, hojas: resumen.hojas.length },
  });
  revalidatePath("/chat");
  return { ok: true };
}

export async function eliminarArchivo(datos: unknown): Promise<Resultado> {
  const campos = esquemaArchivo.safeParse(datos);
  if (!campos.success) return { ok: false, error: primerMensaje(campos.error, "Archivo inválido.") };
  const sesion = await sesionChat();
  if (!sesion.ok) return sesion;

  // Bajo RLS: solo aparece si la carpeta es del usuario.
  const { data: archivo } = await sesion.supabase
    .from("archivos_analisis")
    .select("id, carpeta_id, ruta_storage")
    .eq("id", campos.data.archivo_id)
    .is("eliminado_en", null)
    .maybeSingle();
  if (!archivo) return { ok: false, error: "No se encontró el archivo." };

  const admin = crearClienteAdmin();
  const { error } = await admin.from("archivos_analisis").update({ eliminado_en: new Date().toISOString() }).eq("id", archivo.id);
  if (error) {
    log.aviso("carpetas.eliminar_archivo", { paso: "carpetas.eliminar_archivo", codigo: error.code });
    return { ok: false, error: "No se pudo eliminar el archivo. Intenta de nuevo en un momento." };
  }
  await retirarObjetos(admin, [archivo.ruta_storage]);

  await registrarAuditoria({
    usuarioId: sesion.usuarioId,
    accion: "carpeta_analisis",
    entidad: "archivos_analisis",
    entidadId: archivo.id,
    detalle: { operacion: "eliminar_archivo", carpeta_id: archivo.carpeta_id },
  });
  revalidatePath("/chat");
  return { ok: true };
}

// ---------------------------------------------------------------------------

/** Lee el objeto del bucket `analisis` y valida tamaño y firma ZIP del .xlsx. */
async function descargarDeAnalisis(admin: SupabaseClient<Database>, ruta: string): Promise<{ ok: true; contenido: Uint8Array } | { ok: false; error: string }> {
  const { data, error } = await admin.storage.from(BUCKET_ANALISIS).download(ruta);
  if (error || !data) return { ok: false, error: "No se encontró el archivo subido. Intenta subirlo de nuevo." };
  const contenido = new Uint8Array(await data.arrayBuffer());
  if (contenido.byteLength === 0 || contenido.byteLength > LIMITE_BYTES) return { ok: false, error: "El archivo está vacío o supera los 20 MB." };
  if (!esFirmaXlsx(contenido)) return { ok: false, error: "El archivo no es un libro .xlsx válido. Guárdalo desde Excel como .xlsx e intenta de nuevo." };
  return { ok: true, contenido };
}

/** Borra objetos de Storage sin interrumpir la acción si falla (queda en el log). */
async function retirarObjetos(admin: SupabaseClient<Database>, rutas: string[]): Promise<void> {
  if (rutas.length === 0) return;
  const { error } = await admin.storage.from(BUCKET_ANALISIS).remove(rutas);
  if (error) log.aviso("carpetas.storage", { paso: "carpetas.storage", mensaje: error.message, objetos: rutas.length });
}
