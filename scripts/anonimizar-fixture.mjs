#!/usr/bin/env node
/**
 * Anonimiza un archivo Excel real para usarlo como fixture versionado.
 *
 *   node scripts/anonimizar-fixture.mjs <entrada.xlsx> <salida.xlsx> [factor]
 *
 * Conserva la estructura (hojas, títulos, posiciones, encabezados, fechas) y cambia:
 * - NIT (celdas numéricas o de texto bajo un encabezado "NIT") → NIT sintético estable;
 * - nombre del tercero (celda de texto a la derecha del NIT) → "Tercero NNN", y toda
 *   otra celda con ese mismo nombre en cualquier hoja (p. ej. INGRESOS, RECAUDO);
 * - montos (números con decimales o ≥ 500) → multiplicados por un factor aleatorio
 *   único, así las sumas y totales siguen cuadrando (TOTAL RECAUDO, Total general);
 * - fórmulas → se eliminan y queda el valor, para que el parser lea lo mismo que Excel.
 * No toca: años (1900–2100), meses y conteos pequeños (enteros < 500), fechas, textos.
 * El factor no se guarda: el archivo resultante no permite recuperar las cifras reales.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import * as XLSX from "xlsx";

const [, , entrada, salida, factorArg] = process.argv;
if (!entrada || !salida) {
  console.error("Uso: node scripts/anonimizar-fixture.mjs <entrada.xlsx> <salida.xlsx> [factor]");
  process.exit(1);
}
const factor = factorArg ? Number(factorArg) : 0.6 + Math.random() * 0.8;
if (!Number.isFinite(factor) || factor <= 0) {
  console.error("El factor debe ser un número positivo.");
  process.exit(1);
}

const libro = XLSX.read(readFileSync(entrada), { type: "buffer", cellDates: true, cellNF: false, cellStyles: false });

/** NIT sintético estable por NIT real (9 dígitos, empieza por 9 para no chocar con reales). */
const nitsSinteticos = new Map();
function nitSintetico(nitReal) {
  if (!nitsSinteticos.has(nitReal)) {
    const h = createHash("sha256").update(String(nitReal)).digest("hex");
    nitsSinteticos.set(nitReal, "9" + String(parseInt(h.slice(0, 10), 16) % 100_000_000).padStart(8, "0"));
  }
  return nitsSinteticos.get(nitReal);
}

/** Alias por nombre de tercero (normalizado), consistente en todas las hojas. */
const alias = new Map();
function aliasDe(nombre) {
  const clave = normalizar(nombre);
  if (!alias.has(clave)) alias.set(clave, `Tercero ${String(alias.size + 1).padStart(3, "0")}`);
  return alias.get(clave);
}
function normalizar(texto) {
  return String(texto).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
}

/** "800123456", "800123456-7" o dos NIT separados por "/" (caso real del archivo PROVEEDORES). */
function esNitTexto(v) {
  return typeof v === "string" && /^\s*\d{6,12}(\s*-\s*\d)?(\s*\/\s*\d{6,12}(\s*-\s*\d)?)?\s*$/.test(v);
}
function esNitNumero(v) {
  return typeof v === "number" && Number.isInteger(v) && v >= 100_000 && v < 1e12;
}

// Paso 1: localizar columnas NIT por encabezado y recoger nombres de terceros.
const celdasNit = new Set();
const celdasNombre = new Set();
for (const nombreHoja of libro.SheetNames) {
  const hoja = libro.Sheets[nombreHoja];
  const rango = XLSX.utils.decode_range(hoja["!ref"] ?? "A1");
  for (let f = rango.s.r; f <= rango.e.r; f++) {
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const celda = hoja[XLSX.utils.encode_cell({ r: f, c })];
      if (!celda || typeof celda.v !== "string" || normalizar(celda.v) !== "NIT") continue;
      // Debajo del encabezado NIT, hasta que se acabe el bloque.
      for (let r = f + 1; r <= rango.e.r; r++) {
        const dir = XLSX.utils.encode_cell({ r, c });
        const cn = hoja[dir];
        if (!cn || cn.v === null || cn.v === "" || cn.v === undefined) continue;
        if (!(esNitNumero(cn.v) || esNitTexto(cn.v))) continue;
        celdasNit.add(`${nombreHoja}!${dir}`);
        const dirNombre = XLSX.utils.encode_cell({ r, c: c + 1 });
        const cNombre = hoja[dirNombre];
        if (cNombre && typeof cNombre.v === "string" && cNombre.v.trim()) {
          celdasNombre.add(`${nombreHoja}!${dirNombre}`);
          aliasDe(cNombre.v);
        }
      }
    }
  }
}

// Paso 2: reescribir celdas.
let montos = 0;
let nits = 0;
let nombres = 0;
for (const nombreHoja of libro.SheetNames) {
  const hoja = libro.Sheets[nombreHoja];
  const rango = XLSX.utils.decode_range(hoja["!ref"] ?? "A1");
  for (let f = rango.s.r; f <= rango.e.r; f++) {
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const dir = XLSX.utils.encode_cell({ r: f, c });
      const celda = hoja[dir];
      if (!celda) continue;
      delete celda.f; // sin fórmulas: queda el valor
      delete celda.w;
      const clave = `${nombreHoja}!${dir}`;

      if (celdasNit.has(clave)) {
        if (typeof celda.v === "number") {
          celda.v = Number(nitSintetico(String(celda.v)));
        } else {
          // Conserva la forma ("a/b"): el parser debe seguir viendo el mismo caso.
          celda.v = String(celda.v)
            .replace(/\s/g, "")
            .split("/")
            .map((parte) => nitSintetico(parte.split("-")[0]))
            .join("/");
        }
        nits++;
        continue;
      }
      if (typeof celda.v === "string") {
        const clv = normalizar(celda.v);
        if (celdasNombre.has(clave) || alias.has(clv)) {
          celda.v = aliasDe(celda.v);
          nombres++;
        }
        continue;
      }
      if (celda.t === "n" && typeof celda.v === "number" && !(celda.v instanceof Date)) {
        const v = celda.v;
        const esEntero = Number.isInteger(v);
        if (esEntero && v >= 1900 && v <= 2100) continue; // años
        if (esEntero && Math.abs(v) < 500) continue; // meses, conteos
        celda.v = v * factor;
        montos++;
      }
    }
  }
}

writeFileSync(salida, XLSX.write(libro, { type: "buffer", bookType: "xlsx", cellDates: true }));
console.log(JSON.stringify({ salida, hojas: libro.SheetNames, nits, nombres, terceros: alias.size, montos }));
