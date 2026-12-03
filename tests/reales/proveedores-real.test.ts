/**
 * Pruebas con el archivo PROVEEDORES real (no versionado). Correr con `pnpm test:reales`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsearProveedores } from "@/lib/parser/proveedores";
import { evaluarProveedores } from "@/lib/checks/proveedores";
import { alertasProveedores } from "@/lib/kpi/alertas-proveedores";

const RUTA = join(__dirname, "..", "fixtures", "Feedback", "PROVEEDORES- archivo de RJB.xlsx");
const hayMuestra = existsSync(RUTA);

describe.skipIf(!hayMuestra)("archivo PROVEEDORES real (tests/fixtures/Feedback)", () => {
  const r = hayMuestra ? parsearProveedores(new Uint8Array(readFileSync(RUTA))) : null!;

  it("lee 61 proveedores con NIT y 14 categorías, 48 meses, con la empresa declarada", () => {
    expect(r.hoja).toBe("AGOSTO PROVEE");
    expect(r.meses).toHaveLength(48);
    expect(r.meses[0].periodo).toBe("2022-10-01");
    expect(r.meses[47].periodo).toBe("2026-09-01");
    expect(r.proveedores.filter((p) => p.nit)).toHaveLength(61);
    expect(r.proveedores.filter((p) => !p.nit).map((p) => p.nombre)).toContain("NOMINA");
    expect(r.empresaDeclarada).toBe("Multisalud");
    expect(r.fechaCorte).toBe("2026-09-12");
    expect(r.problemas).toEqual([]);
  });

  it("pasa los checks para agosto 2026 con avisos y reproduce la alerta del analista (ABBOTT +64%)", () => {
    const ev = evaluarProveedores(r, "2026-08-01", "Multisalud IPS");
    expect(ev.estado).toBe("aceptada");
    expect(ev.checks.map((c) => c.codigo)).toEqual(expect.arrayContaining(["nit_repetidos", "meses_posteriores", "empresa"]));

    const pagos = r.hechos.map((h) => ({ nit: h.nit, concepto: h.concepto, periodo: h.periodo, valor: h.valor }));
    const alertas = alertasProveedores(pagos, "2026-08-01");
    const abbott = alertas.filas.find((f) => f.nit === "860002134")!;
    expect(abbott.mesRevision).toBeCloseTo(19942726, 0);
    expect(abbott.mesAnterior).toBeCloseTo(19955686, 0);
    expect(abbott.promedio6).toBeCloseTo(12144783.83, 1);
    expect(abbott.desviacion).toBeCloseTo(0.64, 2);
    expect(abbott.tipo).toBe("Superior");
    expect(alertas.enAlerta).toBeGreaterThan(20);
  });
});
