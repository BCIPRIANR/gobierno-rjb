import "server-only";

import type { Json } from "./supabase/tipos";
import { crearClienteAdmin } from "./supabase/admin";

/**
 * Registro mínimo de eventos del servidor. Emite una línea JSON por evento con
 * identificadores y códigos, nunca montos ni datos personales (CLAUDE.md › Seguridad).
 * Los fallos de efectos posteriores (KPI, avisos, informe) también quedan en
 * `auditoria` con acción `fallo_sistema`, para que el admin los vea en /inicio.
 */

export type CamposLog = {
  /** Módulo y paso donde ocurrió: "cargas.kpi", "informes.guardar", "chat.modelo"… */
  paso: string;
  carga_id?: string | null;
  empresa_id?: string | null;
  periodo?: string | null;
  /** Código de error de Supabase, estado HTTP o nombre de la excepción. */
  codigo?: string | number | null;
  /** Mensaje corto, sin cifras. */
  mensaje?: string | null;
  [extra: string]: Json | undefined;
};

type Nivel = "info" | "aviso" | "error";

function emitir(nivel: Nivel, evento: string, campos: CamposLog) {
  const linea = JSON.stringify({ nivel, evento, ...campos, en: new Date().toISOString() });
  if (nivel === "error") console.error(linea);
  else if (nivel === "aviso") console.warn(linea);
  else console.info(linea);
}

export const log = {
  info: (evento: string, campos: CamposLog) => emitir("info", evento, campos),
  aviso: (evento: string, campos: CamposLog) => emitir("aviso", evento, campos),
  error: (evento: string, campos: CamposLog) => emitir("error", evento, campos),
};

/** Mensaje de una excepción sin volcar el objeto completo. */
export function mensajeDe(e: unknown): string {
  return e instanceof Error ? e.message.slice(0, 300) : "error desconocido";
}

/**
 * Fallo que no interrumpió la acción del usuario pero debe quedar diagnosticable:
 * se registra en el log y en `auditoria` (append-only). Nunca lanza.
 */
export async function registrarFallo(evento: string, campos: CamposLog): Promise<void> {
  log.error(evento, campos);
  try {
    const admin = crearClienteAdmin();
    const { carga_id, empresa_id, ...detalle } = campos;
    const { error } = await admin.from("auditoria").insert({
      usuario_id: null,
      accion: "fallo_sistema",
      entidad: carga_id ? "cargas" : empresa_id ? "empresas" : null,
      entidad_id: carga_id ?? empresa_id ?? null,
      detalle: { evento, empresa_id: empresa_id ?? null, carga_id: carga_id ?? null, ...detalle } as NonNullable<Json>,
    });
    if (error) console.error(JSON.stringify({ nivel: "error", evento: "auditoria.fallo_sistema", codigo: error.code }));
  } catch (e) {
    console.error(JSON.stringify({ nivel: "error", evento: "auditoria.fallo_sistema", mensaje: mensajeDe(e) }));
  }
}
