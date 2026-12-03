/**
 * Pruebas con el INFORMES MULTI real (no versionado: tests/fixtures/ está en .gitignore).
 * Correr con `pnpm test:reales`; se omiten si el archivo no está.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsearInformesMulti } from "@/lib/parser/informes-multi";
import { evaluarInformesMulti } from "@/lib/checks/informes-multi";

const RUTA_MUESTRA = join(__dirname, "..", "fixtures", "INFORMES MULTI.xlsx");
const hayMuestra = existsSync(RUTA_MUESTRA);

function leerMuestra() {
  return parsearInformesMulti(new Uint8Array(readFileSync(RUTA_MUESTRA)));
}

describe.skipIf(!hayMuestra)("parser con el INFORMES MULTI real (tests/fixtures)", () => {
  const r = hayMuestra ? leerMuestra() : null!;

  it("encuentra todas las secciones y ninguna falta", () => {
    expect(r.hojas).toEqual(["TD", "cartera", "TD ING RET"]);
    expect(r.faltantes).toEqual([]);
    expect(r.tablas).toHaveLength(8);
  });

  it("detecta el último mes de cada sección", () => {
    const ultimo = Object.fromEntries(r.tablas.map((t) => [t.seccion, t.ultimoMes]));
    expect(ultimo).toMatchObject({
      ingresos: 7,
      costos_gastos: 7,
      recaudo_entidad: 7,
      recaudo_medio_pago: 6,
      pagos: 6,
      cartera: 5,
      personal_ingreso: 7,
      personal_retiro: 7,
    });
  });

  it("conserva hoja, fila y columna de origen en TD", () => {
    const h = r.hechos.find((x) => x.seccion === "ingresos" && x.concepto === "PROTEGER EPS" && x.mes === 7);
    expect(h).toMatchObject({ valor: 1594084087, hoja_origen: "TD", fila_origen: 8, columna_origen: "H" });
    const c = r.hechos.find((x) => x.seccion === "costos_gastos" && x.concepto === "nomina" && x.mes === 1);
    expect(c).toMatchObject({ fila_origen: 49, columna_origen: "B" });
    expect(c?.valor).toBeCloseTo(1045515682.35, 1);
    const p = r.hechos.find((x) => x.seccion === "pagos" && x.concepto === "cesantias" && x.mes === 2);
    expect(p).toMatchObject({ valor: 791052058, fila_origen: 129, columna_origen: "C" });
  });

  it("lee TOTAL RECAUDO con la tabla de medio de pago (6 meses)", () => {
    expect(r.totalRecaudo?.porMes).toHaveLength(6);
    expect(r.totalRecaudo?.porMes[0]).toMatchObject({ mes: 1, columna: "B" });
    expect(r.totalRecaudo?.porMes[0].valor).toBeCloseTo(5942801513, 0);
    expect(r.totalRecaudo?.totalGeneral).toBeCloseTo(33583773729, 0);
  });

  it("lee cartera con NIT y valores decimales", () => {
    const h = r.hechos.find((x) => x.seccion === "cartera" && x.nit === "800130907" && x.mes === 1);
    expect(h).toMatchObject({ concepto: "SALUD TOTAL SA", hoja_origen: "cartera", fila_origen: 4, columna_origen: "C" });
    expect(h?.valor).toBeCloseTo(4533267808.47, 1);
    const adress = r.hechos.find((x) => x.seccion === "cartera" && x.concepto === "ADRESS" && x.mes === 4);
    expect(adress?.valor).toBe(-1387707861);
  });

  it("lee ingresos y retiros de personal por cargo y mes", () => {
    const aux = r.hechos.filter((x) => x.concepto.startsWith("AUXILIAR ADMINISTRATIV") && x.mes === 1);
    expect(aux.find((x) => x.seccion === "personal_ingreso")).toMatchObject({ valor: 4, unidad: "personas", columna_origen: "B", fila_origen: 11 });
    expect(aux.find((x) => x.seccion === "personal_retiro")).toMatchObject({ valor: 4, columna_origen: "C" });
    expect(r.hechos.filter((x) => x.seccion === "personal_ingreso" && x.mes === 7).reduce((a, x) => a + x.valor, 0)).toBe(16);
  });

  it("no genera hechos desde columnas Total ni desde tablas de detalle sin título", () => {
    expect(r.hechos.some((h) => h.hoja_origen === "TD" && h.fila_origen > 150)).toBe(false);
    expect(r.hechos.filter((h) => h.seccion === "ingresos").every((h) => h.columna_origen <= "H")).toBe(true);
  });

  it("solo reporta variantes de nombre (espacios), no duplicados idénticos", () => {
    expect(r.duplicados.every((d) => !d.identicos)).toBe(true);
    expect(r.duplicados.map((d) => d.concepto)).toEqual(expect.arrayContaining(["AMBULANCIAS", "COLPATRIA"]));
  });

  it("los checks aceptan el archivo para julio y lo rechazan para otro periodo", () => {
    const julio = evaluarInformesMulti(r, "2026-07-01");
    expect(julio.estado).toBe("aceptada");
    expect(julio.checks.find((c) => c.codigo === "total_recaudo")?.ok).toBe(true);
    expect(julio.checks.find((c) => c.codigo === "secciones_atrasadas")?.mensaje).toContain("cartera hasta mayo");

    expect(evaluarInformesMulti(r, "2026-09-01").estado).toBe("rechazada");
    expect(evaluarInformesMulti(r, "2026-06-01").motivoRechazo).toContain("hasta julio");
  });
});
