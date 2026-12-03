/**
 * Las plantillas de docs/paquete-analista/plantillas deben seguir la estructura que
 * leen los parsers: vacías se reconocen completas, y rellenadas con cifras pasan los
 * checks y se aceptarían como carga. Si un parser cambia, esta prueba avisa que hay
 * que regenerar las plantillas (pnpm plantillas) o ajustar el instructivo.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parsearInformesMulti } from "@/lib/parser/informes-multi";
import { parsearProveedores } from "@/lib/parser/proveedores";
import { evaluarInformesMulti } from "@/lib/checks/informes-multi";
import { evaluarProveedores } from "@/lib/checks/proveedores";

const CARPETA = join(__dirname, "..", "docs", "paquete-analista", "plantillas");
const INFORME = "INFORME_MENSUAL - INFORMES MULTI - plantilla.xlsx";
const PROVEEDORES = "PAGOS_PROVEEDOR - PROVEEDORES - plantilla.xlsx";

function plantilla(nombre: string): Uint8Array {
  return new Uint8Array(readFileSync(join(CARPETA, nombre)));
}

type Celda = string | number | boolean | Date | null;

/**
 * Rellena una plantilla como lo haría un contador: pone cifras en las columnas de mes
 * hasta `hastaMes` en toda fila de datos (etiqueta en la primera columna de la tabla)
 * y calcula los totales. Devuelve el libro como bytes.
 */
function rellenar(contenido: Uint8Array, hastaMes: number, opciones: { colEtiqueta: number; colPrimerMes: number; valor: number; hojas?: string[] }): Uint8Array {
  const libro = XLSX.read(contenido, { type: "array", cellDates: true });
  for (const nombre of opciones.hojas ?? libro.SheetNames) {
    const ws = libro.Sheets[nombre];
    const filas = XLSX.utils.sheet_to_json<Celda[]>(ws, { header: 1, defval: null, blankrows: true, raw: true });
    const ref = XLSX.utils.decode_range(ws["!ref"] as string);
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i];
      const etiqueta = f[opciones.colEtiqueta];
      if (typeof etiqueta !== "string" || etiqueta.trim() === "") continue;
      const normal = etiqueta.trim().toUpperCase();
      const esEncabezado = ["NIT", "ENTIDAD", "NOMBRE NIT", "CATEGORÍA", "CATEGORÍA DE PAGO", "RECAUDO POR ENTIDAD", "RECAUDO POR MEDIO DE PAGO", "CARGO", "CUENTA DE SUELDO", "CUENTAS PROVEEDORES", "CONCEPTO"].includes(normal);
      const esTitulo = ["INGRESOS", "COSTOS Y GASTOS", "RECAUDO", "PAGOS"].includes(normal);
      if (esEncabezado || esTitulo || normal.startsWith("TOTAL")) continue;
      for (let m = 0; m < hastaMes; m++) {
        const c = XLSX.utils.encode_cell({ r: ref.s.r + i, c: ref.s.c + opciones.colPrimerMes + m });
        ws[c] = { t: "n", v: opciones.valor };
      }
    }
  }
  return new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

/** Escribe `valores` a partir de la columna B en la fila cuya columna A es `etiqueta`. */
function escribirFila(contenido: Uint8Array, hoja: string, etiqueta: string, valores: number[]): Uint8Array {
  const libro = XLSX.read(contenido, { type: "array", cellDates: true });
  const ws = libro.Sheets[hoja];
  const filas = XLSX.utils.sheet_to_json<Celda[]>(ws, { header: 1, defval: null, blankrows: true, raw: true });
  const ref = XLSX.utils.decode_range(ws["!ref"] as string);
  const i = filas.findIndex((f) => typeof f[0] === "string" && f[0].trim().toUpperCase() === etiqueta);
  if (i < 0) throw new Error(`No existe la fila ${etiqueta}`);
  valores.forEach((v, m) => {
    ws[XLSX.utils.encode_cell({ r: ref.s.r + i, c: ref.s.c + 1 + m })] = { t: "n", v };
  });
  return new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

describe("plantilla INFORME_MENSUAL (INFORMES MULTI)", () => {
  it("vacía: el parser reconoce las 3 hojas, las 4 secciones de TD, TOTAL RECAUDO, cartera y personal", () => {
    const r = parsearInformesMulti(plantilla(INFORME));
    expect(r.hojas).toEqual(["TD", "cartera", "TD ING RET"]);
    expect(r.faltantes).toEqual([]);
    expect(r.tablas.map((t) => t.seccion)).toEqual(["ingresos", "costos_gastos", "recaudo_entidad", "recaudo_medio_pago", "pagos", "cartera", "personal_ingreso", "personal_retiro"]);
    expect(r.totalRecaudo).not.toBeNull();
    expect(r.hechos).toEqual([]);
    expect(r.problemas).toEqual([]);
    for (const t of r.tablas.filter((x) => !x.seccion.startsWith("personal"))) expect(t.meses).toHaveLength(12);
  });

  it("rellenada hasta julio: pasa los checks y se acepta con periodo julio", () => {
    // TD, cartera y TD ING RET tienen la etiqueta en columnas distintas: se rellenan por separado.
    let lleno = rellenar(plantilla(INFORME), 7, { hojas: ["TD"], colEtiqueta: 0, colPrimerMes: 1, valor: 1_000_000 });
    lleno = rellenar(lleno, 7, { hojas: ["cartera"], colEtiqueta: 1, colPrimerMes: 2, valor: 2_000_000 });
    // Personal: 3 columnas por mes (ingreso, retiro, total); 7 meses = 21 columnas con 1 persona.
    lleno = rellenar(lleno, 21, { hojas: ["TD ING RET"], colEtiqueta: 0, colPrimerMes: 1, valor: 1 });
    // TOTAL RECAUDO = suma de las dos tablas de recaudo (3 + 3 filas de 1 millón) por mes.
    lleno = escribirFila(lleno, "TD", "TOTAL RECAUDO", Array.from({ length: 7 }, () => 6_000_000));

    const r = parsearInformesMulti(lleno);
    expect(r.faltantes).toEqual([]);
    expect(r.problemas).toEqual([]);
    expect(r.hechos.filter((h) => h.seccion === "ingresos")).toHaveLength(3 * 7);
    expect(r.hechos.filter((h) => h.seccion === "cartera")).toHaveLength(3 * 7);
    expect(r.hechos.filter((h) => h.seccion === "personal_ingreso")).toHaveLength(4 * 7);
    expect(r.totalRecaudo?.porMes).toHaveLength(7);

    const evaluacion = evaluarInformesMulti(r, "2026-07-01");
    const errores = evaluacion.checks.filter((c) => c.nivel === "error" && !c.ok);
    expect(errores).toEqual([]);
    expect(evaluacion.estado).toBe("aceptada");
    expect(evaluacion.ultimoMesDatos).toBe(7);
  });
});

describe("plantilla PAGOS_PROVEEDOR (PROVEEDORES)", () => {
  it("vacía: el parser encuentra el encabezado NIT / PROVEEDORES con 12 fechas de mes", () => {
    const r = parsearProveedores(plantilla(PROVEEDORES));
    expect(r.hoja).toBe("PROVEEDORES");
    expect(r.filaEncabezado).toBe(3);
    expect(r.meses).toHaveLength(12);
    expect(r.meses[0].periodo).toBe("2026-01-01");
    expect(r.meses[11].periodo).toBe("2026-12-01");
    expect(r.fechaCorte).toBe("2026-12-31");
    expect(r.faltantes).toEqual([]);
    expect(r.proveedores.map((p) => p.nombre)).toEqual(["Proveedor 1", "Proveedor 2", "Proveedor 3", "Arriendo (sin NIT)"]);
    expect(r.hechos).toEqual([]);
  });

  it("rellenada con NIT y 8 meses: pasa los checks con periodo agosto", () => {
    const libro = XLSX.read(plantilla(PROVEEDORES), { type: "array", cellDates: true });
    const ws = libro.Sheets["PROVEEDORES"];
    const nits = ["900111222", "800333444", "901555666"];
    nits.forEach((nit, i) => {
      ws[XLSX.utils.encode_cell({ r: 3 + i, c: 0 })] = { t: "s", v: nit };
      for (let m = 0; m < 8; m++) ws[XLSX.utils.encode_cell({ r: 3 + i, c: 4 + m })] = { t: "n", v: 500_000 * (m + 1) };
    });
    const r = parsearProveedores(new Uint8Array(XLSX.write(libro, { type: "array", bookType: "xlsx" }) as ArrayBuffer));
    expect(r.nitInvalidos).toEqual([]);
    expect(r.hechos).toHaveLength(3 * 8);
    const evaluacion = evaluarProveedores(r, "2026-08-01", "Empresa Demo");
    expect(evaluacion.checks.filter((c) => c.nivel === "error" && !c.ok)).toEqual([]);
    expect(evaluacion.estado).toBe("aceptada");
  });
});
