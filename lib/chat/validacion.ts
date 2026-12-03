import { z } from "zod";
import { EXTENSION_PERMITIDA, esFirmaXlsx, LIMITE_BYTES, MIME_XLSX, validarArchivoXlsx, type ResultadoValidacion } from "@/lib/cargas/validacion";

/**
 * Reglas de "Mis carpetas de análisis" (chat). Funciones puras: se prueban sin base.
 * Límites (CLAUDE.md › Carpetas de análisis): 3 carpetas por usuario, 10 archivos por
 * carpeta, solo .xlsx de máximo 20 MB. La base repite estos límites con triggers.
 */

export const MAX_CARPETAS = 3;
export const MAX_ARCHIVOS_POR_CARPETA = 10;
export const MAX_NOMBRE_CARPETA = 60;
/** Filas que una llamada de la herramienta `leer_archivo_analisis` devuelve como máximo. */
export const MAX_FILAS_LECTURA = 200;
export const BUCKET_ANALISIS = "analisis";
/** Etiqueta obligatoria al inicio de toda respuesta basada en estos archivos. */
export const ETIQUETA_ANALISIS = "Análisis sobre archivo subido por ti (no validado por el sistema)";

export { EXTENSION_PERMITIDA, esFirmaXlsx, LIMITE_BYTES, MIME_XLSX, validarArchivoXlsx };
export type { ResultadoValidacion };

const uuid = (mensaje: string) => z.string().uuid(mensaje);

export const esquemaNombreCarpeta = z
  .string({ message: "Escribe un nombre para la carpeta." })
  .trim()
  .min(1, "Escribe un nombre para la carpeta.")
  .max(MAX_NOMBRE_CARPETA, `El nombre puede tener máximo ${MAX_NOMBRE_CARPETA} caracteres.`);

export const esquemaCrearCarpeta = z.object({ nombre: esquemaNombreCarpeta });

export const esquemaRenombrarCarpeta = z.object({
  carpeta_id: uuid("Carpeta inválida. Recarga la página."),
  nombre: esquemaNombreCarpeta,
});

export const esquemaCarpeta = z.object({ carpeta_id: uuid("Carpeta inválida. Recarga la página.") });

/** Paso 1 de la subida: el servidor valida y emite la URL firmada. */
export const esquemaPrepararArchivo = z.object({
  carpeta_id: uuid("Carpeta inválida. Recarga la página."),
  nombre_archivo: z.string().min(1, "Adjunta el archivo .xlsx que quieres subir.").max(255, "El nombre del archivo es muy largo."),
  tamano: z.number().int().positive("Adjunta el archivo .xlsx que quieres subir."),
});

/** Paso 2: el archivo ya está en Storage; se lee, se indexa y se registra. */
export const esquemaRegistrarArchivo = z.object({
  carpeta_id: uuid("Carpeta inválida. Recarga la página."),
  archivo_id: uuid("Archivo inválido. Intenta subirlo de nuevo."),
  nombre_archivo: z.string().min(1).max(255),
});

export const esquemaArchivo = z.object({ archivo_id: uuid("Archivo inválido. Recarga la página.") });

/** Entrada de la herramienta `leer_archivo_analisis` del chat. */
export const esquemaLecturaArchivo = z.object({
  archivo_id: z.string().uuid(),
  hoja: z.string().min(1).max(120),
  fila_desde: z.number().int().min(1),
  fila_hasta: z.number().int().min(1),
});

export function puedeCrearCarpeta(carpetasActivas: number): ResultadoValidacion {
  if (carpetasActivas >= MAX_CARPETAS) {
    return { ok: false, error: `Máximo ${MAX_CARPETAS} carpetas. Elimina una para crear otra.` };
  }
  return { ok: true };
}

export function puedeSubirArchivo(archivosActivos: number): ResultadoValidacion {
  if (archivosActivos >= MAX_ARCHIVOS_POR_CARPETA) {
    return { ok: false, error: `Máximo ${MAX_ARCHIVOS_POR_CARPETA} archivos por carpeta. Elimina uno para subir otro.` };
  }
  return { ok: true };
}

/** Ruta en el bucket `analisis`: {usuario_id}/{carpeta_id}/{archivo_id}.xlsx */
export function rutaStorageAnalisis(usuarioId: string, carpetaId: string, archivoId: string): string {
  return `${usuarioId}/${carpetaId}/${archivoId}${EXTENSION_PERMITIDA}`;
}

/**
 * Rango de filas que se leerá: 1-based, dentro del total de la hoja y de máximo
 * MAX_FILAS_LECTURA filas. Devuelve null si el inicio queda fuera de la hoja.
 */
export function rangoLectura(filaDesde: number, filaHasta: number, totalFilas: number): { desde: number; hasta: number } | null {
  const desde = Math.max(1, Math.floor(filaDesde));
  if (totalFilas < 1 || desde > totalFilas) return null;
  const hastaPedida = Math.max(desde, Math.floor(filaHasta));
  const hasta = Math.min(totalFilas, hastaPedida, desde + MAX_FILAS_LECTURA - 1);
  return { desde, hasta };
}

/** Preguntas que se ofrecen al seleccionar un archivo. Nombran el archivo para que el modelo lo ubique. */
export function sugerenciasParaArchivo(nombreArchivo: string, carpeta: string): string[] {
  const ref = `el archivo "${nombreArchivo}" de mi carpeta "${carpeta}"`;
  return [`¿Qué contiene ${ref}?`, `Resume los totales por columna de ${ref}`, `¿Qué me recomiendas con los datos de ${ref}?`];
}
