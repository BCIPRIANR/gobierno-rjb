import { describe, expect, it } from "vitest";
import { esquemaKpi, esquemaMeta, esquemaUsuarioEditar, esquemaUsuarioNuevo, leerNumero, metaABase, metaDesdeBase, necesitaEmpresas } from "@/lib/admin/validacion";

describe("leerNumero", () => {
  it("entiende el formato español y el de máquina", () => {
    expect(leerNumero("8.000,5")).toBe(8000.5);
    expect(leerNumero("8000.5")).toBe(8000.5);
    expect(leerNumero("43,3")).toBe(43.3);
    expect(leerNumero(" 12 ")).toBe(12);
    expect(leerNumero("-1.387.707.861")).toBe(-1387707861);
  });

  it("devuelve null si no es un número", () => {
    expect(leerNumero("")).toBeNull();
    expect(leerNumero("ocho")).toBeNull();
    expect(leerNumero(null)).toBeNull();
  });
});

describe("conversión de metas", () => {
  it("COP millones ↔ pesos y % ↔ fracción; el resto igual", () => {
    expect(metaABase(8000.5, "cop")).toBe(8_000_500_000);
    expect(metaDesdeBase(8_000_500_000, "cop")).toBe(8000.5);
    expect(metaABase(43.3, "pct")).toBeCloseTo(0.433, 10);
    expect(metaDesdeBase(0.433, "pct")).toBeCloseTo(43.3, 10);
    expect(metaABase(148, "dias")).toBe(148);
    expect(metaABase(0.13, "x")).toBe(0.13);
  });
});

describe("esquemas", () => {
  const empresa = "0c964ac3-3ec3-4336-8f3d-cc7146c212ee";

  it("meta: periodo YYYY-MM → primer día y valor como texto", () => {
    const r = esquemaMeta.safeParse({ empresa_id: empresa, kpi_codigo: "ingresos", periodo: "2026-07", valor: "8.000,5", nota: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.periodo).toBe("2026-07-01");
    expect(esquemaMeta.safeParse({ empresa_id: empresa, kpi_codigo: "Ingresos!", periodo: "2026-07", valor: "1" }).success).toBe(false);
    expect(esquemaMeta.safeParse({ empresa_id: empresa, kpi_codigo: "ingresos", periodo: "2026-13", valor: "1" }).success).toBe(false);
  });

  it("usuario: normaliza correo y teléfono; exige rol válido", () => {
    const r = esquemaUsuarioNuevo.safeParse({ email: " Ana@Empresa.com ", nombre: "Ana", rol: "gerente", telefono_whatsapp: "+57 300 123 4567", empresas: [empresa] });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data).toMatchObject({ email: "ana@empresa.com", telefono_whatsapp: "573001234567" });
    expect(esquemaUsuarioNuevo.safeParse({ email: "x", nombre: "Ana", rol: "gerente", telefono_whatsapp: "", empresas: [] }).success).toBe(false);
    expect(esquemaUsuarioNuevo.safeParse({ email: "a@b.co", nombre: "Ana", rol: "jefe", telefono_whatsapp: "", empresas: [] }).success).toBe(false);
    expect(esquemaUsuarioNuevo.safeParse({ email: "a@b.co", nombre: "Ana", rol: "gerente", telefono_whatsapp: "12", empresas: [] }).success).toBe(false);
    expect(esquemaUsuarioEditar.safeParse({ id: empresa, nombre: "Ana", rol: "admin", telefono_whatsapp: "", activo: true, empresas: [] }).success).toBe(true);
  });

  it("kpi: sentido válido y textos mínimos", () => {
    const base = { codigo: "ingresos", nombre: "Ingresos", definicion: "Facturación del mes.", formula_texto: "Σ INGRESOS", sentido: "mayor_mejor", umbral_alerta: "", umbral_ok: "", activo: true };
    expect(esquemaKpi.safeParse(base).success).toBe(true);
    expect(esquemaKpi.safeParse({ ...base, sentido: "arriba" }).success).toBe(false);
    expect(esquemaKpi.safeParse({ ...base, definicion: "x" }).success).toBe(false);
  });

  it("gerente y contador necesitan empresas; founder y admin no", () => {
    expect(necesitaEmpresas("gerente")).toBe(true);
    expect(necesitaEmpresas("contador")).toBe(true);
    expect(necesitaEmpresas("founder")).toBe(false);
    expect(necesitaEmpresas("admin")).toBe(false);
  });
});
