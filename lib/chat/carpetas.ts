import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/tipos";

/** Lo que la interfaz y el chat necesitan de un archivo de análisis (sin el índice completo). */
export type ArchivoAnalisis = {
  id: string;
  carpeta_id: string;
  nombre_archivo: string;
  tamano: number;
  subido_en: string;
  hojas: string[];
};

export type CarpetaAnalisis = {
  id: string;
  nombre: string;
  creada_en: string;
  archivos: ArchivoAnalisis[];
};

function nombresDeHojas(resumen: unknown): string[] {
  if (!resumen || typeof resumen !== "object" || Array.isArray(resumen)) return [];
  const hojas = (resumen as { hojas?: unknown }).hojas;
  if (!Array.isArray(hojas)) return [];
  return hojas
    .map((h) => (h && typeof h === "object" && typeof (h as { nombre?: unknown }).nombre === "string" ? (h as { nombre: string }).nombre : null))
    .filter((n): n is string => n !== null);
}

/**
 * Carpetas activas del usuario de la sesión con sus archivos activos. Lee con el
 * cliente del usuario: RLS garantiza que solo salgan las suyas.
 */
export async function listarCarpetas(supabase: SupabaseClient<Database>): Promise<CarpetaAnalisis[]> {
  const [{ data: carpetas }, { data: archivos }] = await Promise.all([
    supabase.from("carpetas_analisis").select("id, nombre, creada_en").is("eliminada_en", null).order("creada_en"),
    supabase.from("archivos_analisis").select("id, carpeta_id, nombre_archivo, tamano, subido_en, resumen").is("eliminado_en", null).order("subido_en"),
  ]);
  const porCarpeta = new Map<string, ArchivoAnalisis[]>();
  for (const a of archivos ?? []) {
    const lista = porCarpeta.get(a.carpeta_id) ?? [];
    lista.push({ id: a.id, carpeta_id: a.carpeta_id, nombre_archivo: a.nombre_archivo, tamano: Number(a.tamano), subido_en: a.subido_en, hojas: nombresDeHojas(a.resumen) });
    porCarpeta.set(a.carpeta_id, lista);
  }
  return (carpetas ?? []).map((c) => ({ id: c.id, nombre: c.nombre, creada_en: c.creada_en, archivos: porCarpeta.get(c.id) ?? [] }));
}
