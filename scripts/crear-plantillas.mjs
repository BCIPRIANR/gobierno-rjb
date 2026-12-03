/**
 * Genera las plantillas vacías que se envían a contadores y al analista:
 *   docs/paquete-analista/plantillas/*.xlsx
 *
 * Las plantillas siguen exactamente la estructura que leen los parsers
 * (lib/parser/informes-multi.ts y lib/parser/proveedores.ts); la prueba
 * tests/plantillas.test.ts comprueba que sigan siendo compatibles.
 *
 *   pnpm plantillas
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as XLSX from "xlsx";

const DESTINO = join(process.cwd(), "docs", "paquete-analista", "plantillas");
const ANIO = 2026;

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];
const MESES_MINUSCULA = MESES_LARGOS.map((m) => m.toLowerCase());

const vacios = (n) => Array.from({ length: n }, () => null);

/** Tabla de meses: encabezado + filas de ejemplo (sin valores) + "Total general". */
function tablaMeses(etiqueta, conceptos) {
  return [
    [etiqueta, ...MESES_CORTOS, "Total general"],
    ...conceptos.map((c) => [c, ...vacios(13)]),
    ["Total general", ...vacios(13)],
  ];
}

function hojaTD() {
  return [
    ["INGRESOS"],
    [],
    ...tablaMeses("Nombre Nit", ["EPS o pagador 1", "EPS o pagador 2", "EPS o pagador 3"]),
    [],
    ["COSTOS Y GASTOS"],
    [],
    ...tablaMeses("Categoría", ["Nómina", "Proveedores", "Arriendos", "Servicios públicos", "Impuestos"]),
    [],
    ["RECAUDO"],
    [],
    ...tablaMeses("Recaudo por entidad", ["EPS o pagador 1", "EPS o pagador 2", "EPS o pagador 3"]),
    [],
    ...tablaMeses("Recaudo por medio de pago", ["Efectivo", "Transferencia", "Tarjeta"]),
    [],
    ["TOTAL RECAUDO", ...vacios(13)],
    [],
    ["PAGOS"],
    [],
    ...tablaMeses("Categoría de pago", ["Nómina", "Proveedores", "Arriendos", "Impuestos"]),
  ];
}

function hojaCartera() {
  return [
    ["NIT", "ENTIDAD", ...MESES_LARGOS],
    ["", "EPS o pagador 1", ...vacios(12)],
    ["", "EPS o pagador 2", ...vacios(12)],
    ["", "EPS o pagador 3", ...vacios(12)],
    ["", "Total general", ...vacios(12)],
  ];
}

function hojaPersonal() {
  const filaMeses = [null];
  const filaSub = ["CARGO"];
  for (const m of MESES_MINUSCULA) {
    filaMeses.push(m, null, `Total ${m}`);
    filaSub.push("ingreso", "retiro", null);
  }
  const cargos = ["Auxiliar administrativo", "Auxiliar de enfermería", "Médico general", "Conductor"];
  return [
    ["Cuenta de SUELDO", "MES", "ESTADO"],
    filaMeses,
    filaSub,
    ...cargos.map((c) => [c, ...vacios(36)]),
    ["Total general", ...vacios(36)],
  ];
}

function hojaProveedores() {
  const fechas = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(ANIO, i, 1)));
  return [
    ["CUENTAS PROVEEDORES"],
    [new Date(Date.UTC(ANIO, 11, 31))],
    ["NIT", "PROVEEDORES", "CARTERA", "CONCEPTO", ...fechas],
    ["", "Proveedor 1", null, "Insumos", ...vacios(12)],
    ["", "Proveedor 2", null, "Equipo médico", ...vacios(12)],
    ["", "Proveedor 3", null, "Servicios", ...vacios(12)],
    [null, "Arriendo (sin NIT)", null, "Arriendo", ...vacios(12)],
    ["", "TOTAL", null, null, ...vacios(12)],
  ];
}

/** Propuesta (sin parser todavía): se confirma con el analista antes de programar la lectura. */
function hojaCarteraEdades() {
  return [
    ["NIT", "ENTIDAD", "SIN VENCER", "1 - 29", "30 - 60", "61 - 90", "91 - 180", "181 - 360", "MAYOR DE 360", "TOTAL"],
    ["", "EPS o pagador 1", ...vacios(8)],
    ["", "EPS o pagador 2", ...vacios(8)],
    ["", "Total general", ...vacios(8)],
  ];
}

function hojaLiquidez() {
  const conceptos = ["Nómina y seguridad social", "Arriendos", "Servicios públicos", "Proveedores críticos", "Impuestos", "Obligaciones financieras"];
  return [
    ["Concepto", ...MESES_CORTOS],
    ...conceptos.map((c) => [c, ...vacios(12)]),
    ["TOTAL LIQUIDEZ MÍNIMA REQUERIDA", ...vacios(12)],
  ];
}

function anchos(n, primera = 34) {
  return [{ wch: primera }, ...Array.from({ length: n }, () => ({ wch: 14 }))];
}

function libro(hojas) {
  const wb = XLSX.utils.book_new();
  for (const [nombre, filas, opciones] of hojas) {
    const ws = XLSX.utils.aoa_to_sheet(filas, { cellDates: true });
    ws["!cols"] = opciones?.cols ?? anchos(14);
    if (opciones?.formatoFechas) {
      for (const dir in ws) {
        if (dir[0] !== "!" && ws[dir].t === "d") ws[dir].z = "mmm-yy";
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, nombre);
  }
  return wb;
}

export function crearPlantillas(destino = DESTINO) {
  mkdirSync(destino, { recursive: true });
  const archivos = [
    [
      "INFORME_MENSUAL - INFORMES MULTI - plantilla.xlsx",
      libro([
        ["TD", hojaTD()],
        ["cartera", hojaCartera(), { cols: [{ wch: 14 }, { wch: 34 }, ...Array.from({ length: 12 }, () => ({ wch: 14 }))] }],
        ["TD ING RET", hojaPersonal(), { cols: anchos(36, 30) }],
      ]),
    ],
    [
      "PAGOS_PROVEEDOR - PROVEEDORES - plantilla.xlsx",
      libro([["PROVEEDORES", hojaProveedores(), { cols: [{ wch: 14 }, { wch: 34 }, { wch: 10 }, { wch: 22 }, ...Array.from({ length: 12 }, () => ({ wch: 13 }))], formatoFechas: true }]]),
    ],
    [
      "PROPUESTA - cartera por edades y liquidez minima.xlsx",
      libro([
        ["CARTERA POR EDADES", hojaCarteraEdades(), { cols: [{ wch: 14 }, { wch: 34 }, ...Array.from({ length: 8 }, () => ({ wch: 14 }))] }],
        ["LIQUIDEZ MINIMA", hojaLiquidez()],
      ]),
    ],
  ];
  const rutas = [];
  for (const [nombre, wb] of archivos) {
    const ruta = join(destino, nombre);
    writeFileSync(ruta, XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }));
    rutas.push(ruta);
  }
  return rutas;
}

if (process.argv[1] && process.argv[1].endsWith("crear-plantillas.mjs")) {
  for (const r of crearPlantillas()) console.log("creada", r);
}
