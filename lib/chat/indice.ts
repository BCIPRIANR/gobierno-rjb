import * as XLSX from "xlsx";
import { MAX_FILAS_LECTURA, rangoLectura } from "./validacion";

/**
 * Índice y lectura por rangos de un libro .xlsx de las carpetas de análisis.
 * Funciones puras: no saben de base ni de Storage. El índice se guarda en
 * `archivos_analisis.resumen` y es lo que la IA ve primero; las filas se leen
 * después, por rangos de máximo MAX_FILAS_LECTURA.
 */

export type Celda = string | number | boolean | null;

export type IndiceHoja = {
  nombre: string;
  filas: number;
  columnas: number;
  /** Fila (1-based) donde se detectó el encabezado; null si no se reconoció ninguno. */
  fila_encabezado: number | null;
  encabezados: string[];
  /** Hasta 5 filas no vacías después del encabezado. */
  muestra: Celda[][];
};

export type IndiceArchivo = { version: 1; generado_en: string; hojas: IndiceHoja[] };

export type LecturaFilas =
  | { ok: true; hoja: string; total_filas: number; desde: number; hasta: number; encabezados: string[]; filas: { fila: number; celdas: Celda[] }[] }
  | { ok: false; error: string };

/** Columnas que se leen como máximo (evita respuestas enormes por hojas muy anchas). */
export const MAX_COLUMNAS = 60;
/** Caracteres por celda de texto. */
export const MAX_TEXTO_CELDA = 200;
export const FILAS_MUESTRA = 5;
/** Filas iniciales donde se busca el encabezado. */
const FILAS_BUSQUEDA_ENCABEZADO = 30;

function abrirLibro(contenido: Uint8Array): XLSX.WorkBook {
  return XLSX.read(contenido, { type: "array", cellDates: true });
}

function dimensiones(hoja: XLSX.WorkSheet): { filas: number; columnas: number } {
  if (!hoja["!ref"]) return { filas: 0, columnas: 0 };
  const r = XLSX.utils.decode_range(hoja["!ref"]);
  return { filas: r.e.r + 1, columnas: r.e.c + 1 };
}

function normalizarCelda(v: unknown): Celda {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  const texto = String(v).replace(/\s+/g, " ").trim();
  if (texto === "") return null;
  return texto.length > MAX_TEXTO_CELDA ? `${texto.slice(0, MAX_TEXTO_CELDA)}…` : texto;
}

/** Quita celdas vacías al final de la fila. */
function recortar(fila: Celda[]): Celda[] {
  let fin = fila.length;
  while (fin > 0 && fila[fin - 1] === null) fin -= 1;
  return fila.slice(0, fin);
}

/** Filas [desde, hasta] (1-based, inclusive) como matriz; cada fila con sus celdas normalizadas. */
function matriz(hoja: XLSX.WorkSheet, desde: number, hasta: number, columnas: number): Celda[][] {
  if (columnas === 0 || hasta < desde) return [];
  const rango: XLSX.Range = { s: { r: desde - 1, c: 0 }, e: { r: hasta - 1, c: Math.min(columnas, MAX_COLUMNAS) - 1 } };
  const crudas = XLSX.utils.sheet_to_json<unknown[]>(hoja, { header: 1, range: rango, defval: null, raw: true, blankrows: true });
  const filas: Celda[][] = [];
  for (let i = 0; i < hasta - desde + 1; i += 1) {
    filas.push(recortar((crudas[i] ?? []).map(normalizarCelda)));
  }
  return filas;
}

/**
 * Encabezado: primera fila (entre las 30 iniciales) con al menos dos celdas llenas
 * donde la mayoría son texto. Devuelve índice 0-based dentro de `filas` o -1.
 */
export function detectarEncabezado(filas: Celda[][]): number {
  for (let i = 0; i < filas.length; i += 1) {
    const llenas = filas[i].filter((c) => c !== null);
    if (llenas.length < 2) continue;
    const textos = llenas.filter((c) => typeof c === "string").length;
    if (textos * 2 >= llenas.length) return i;
  }
  return -1;
}

function textoEncabezado(c: Celda, indice: number): string {
  if (c === null) return XLSX.utils.encode_col(indice);
  return typeof c === "string" ? c : String(c);
}

export function indexarHoja(nombre: string, hoja: XLSX.WorkSheet): IndiceHoja {
  const { filas, columnas } = dimensiones(hoja);
  const iniciales = matriz(hoja, 1, Math.min(filas, FILAS_BUSQUEDA_ENCABEZADO), columnas);
  const iEncabezado = detectarEncabezado(iniciales);
  const encabezados = iEncabezado >= 0 ? iniciales[iEncabezado].map(textoEncabezado) : [];

  // Muestra: las siguientes filas no vacías después del encabezado (o desde el inicio).
  const inicioMuestra = iEncabezado >= 0 ? iEncabezado + 2 : 1;
  const muestra: Celda[][] = [];
  let fila = inicioMuestra;
  while (muestra.length < FILAS_MUESTRA && fila <= filas) {
    const bloque = matriz(hoja, fila, Math.min(filas, fila + 49), columnas);
    for (const f of bloque) {
      if (f.length > 0) muestra.push(f);
      if (muestra.length >= FILAS_MUESTRA) break;
    }
    fila += 50;
  }

  return {
    nombre,
    filas,
    columnas: Math.min(columnas, MAX_COLUMNAS),
    fila_encabezado: iEncabezado >= 0 ? iEncabezado + 1 : null,
    encabezados,
    muestra,
  };
}

/** Índice de todas las hojas del libro. Lanza si el contenido no es un libro legible. */
export function indexarLibro(contenido: Uint8Array, ahora: Date = new Date()): IndiceArchivo {
  const libro = abrirLibro(contenido);
  return {
    version: 1,
    generado_en: ahora.toISOString(),
    hojas: libro.SheetNames.map((nombre) => indexarHoja(nombre, libro.Sheets[nombre])),
  };
}

/** Filas de una hoja por rango (1-based, inclusive). Nunca más de MAX_FILAS_LECTURA. */
export function leerFilas(contenido: Uint8Array, nombreHoja: string, filaDesde: number, filaHasta: number): LecturaFilas {
  const libro = abrirLibro(contenido);
  const nombre = libro.SheetNames.find((n) => n === nombreHoja) ?? libro.SheetNames.find((n) => n.trim().toLowerCase() === nombreHoja.trim().toLowerCase());
  if (!nombre) {
    return { ok: false, error: `La hoja "${nombreHoja}" no existe. Hojas disponibles: ${libro.SheetNames.join(", ")}.` };
  }
  const hoja = libro.Sheets[nombre];
  const { filas, columnas } = dimensiones(hoja);
  const rango = rangoLectura(filaDesde, filaHasta, filas);
  if (!rango) {
    return { ok: false, error: filas === 0 ? `La hoja "${nombre}" está vacía.` : `La hoja "${nombre}" tiene ${filas} filas; pide un rango dentro de ese total.` };
  }
  const indice = indexarHoja(nombre, hoja);
  const celdas = matriz(hoja, rango.desde, rango.hasta, columnas);
  return {
    ok: true,
    hoja: nombre,
    total_filas: filas,
    desde: rango.desde,
    hasta: rango.hasta,
    encabezados: indice.encabezados,
    filas: celdas.map((c, i) => ({ fila: rango.desde + i, celdas: c })).slice(0, MAX_FILAS_LECTURA),
  };
}
