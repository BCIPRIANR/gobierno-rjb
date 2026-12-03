import { z } from "zod";
import type { UnidadKpi } from "@/lib/formato";

/** Esquemas y conversiones del módulo de administración (puros, con pruebas). */

export const ROLES = ["founder", "admin", "gerente", "contador"] as const;
export const SENTIDOS = ["mayor_mejor", "menor_mejor", "neutro"] as const;

const uuid = z.string().uuid("Identificador inválido.");
const mes = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Elige el mes (YYYY-MM).")
  .transform((m) => `${m}-01`);

/** Número escrito en español ("8.000,5") o en formato máquina ("8000.5"). */
export function leerNumero(texto: unknown): number | null {
  if (typeof texto === "number") return Number.isFinite(texto) ? texto : null;
  if (typeof texto !== "string") return null;
  const limpio = texto.trim().replace(/\s/g, "");
  if (!limpio) return null;
  // Con coma es formato español (puntos de miles); "1.387.707" sin coma también son miles.
  const normalizado = limpio.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(limpio) ? limpio.replace(/\./g, "").replace(",", ".") : limpio;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : null;
}

/** Valor tal como lo escribe el analista → valor en la unidad de la base (pesos, fracción, etc.). */
export function metaABase(valorEscrito: number, unidad: UnidadKpi): number {
  switch (unidad) {
    case "cop":
      return Math.round(valorEscrito * 1_000_000);
    case "pct":
      return valorEscrito / 100;
    default:
      return valorEscrito;
  }
}

/** Valor en la base → como lo escribe el analista (COP millones, %, etc.). */
export function metaDesdeBase(valorBase: number, unidad: UnidadKpi): number {
  switch (unidad) {
    case "cop":
      return valorBase / 1_000_000;
    case "pct":
      return valorBase * 100;
    default:
      return valorBase;
  }
}

export const ETIQUETA_UNIDAD_META: Record<UnidadKpi, string> = {
  cop: "COP millones",
  pct: "%",
  x: "veces",
  dias: "días",
  personas: "personas",
};

export const esquemaMeta = z.object({
  empresa_id: uuid,
  kpi_codigo: z.string().regex(/^[a-z0-9_]{2,40}$/, "KPI inválido."),
  periodo: mes,
  /** Texto tal como se escribió; se convierte con leerNumero + metaABase. */
  valor: z.string().trim().min(1, "Escribe el valor de la meta."),
  nota: z.string().trim().max(300, "La nota es muy larga (máximo 300 caracteres).").optional().or(z.literal("")),
});

export const esquemaQuitarMeta = z.object({ empresa_id: uuid, kpi_codigo: z.string().min(1), periodo: mes });

const telefono = z
  .string()
  .trim()
  .transform((t) => t.replace(/\D/g, ""))
  .refine((t) => t === "" || /^\d{8,15}$/.test(t), "Teléfono inválido: usa el formato E.164 sin '+', p. ej. 573001234567.");

export const esquemaUsuarioNuevo = z.object({
  email: z.string().trim().toLowerCase().email("Correo inválido."),
  nombre: z.string().trim().min(2, "Escribe el nombre.").max(120),
  rol: z.enum(ROLES, { message: "Elige un rol." }),
  telefono_whatsapp: telefono,
  empresas: z.array(uuid).max(20),
});

export const esquemaUsuarioEditar = esquemaUsuarioNuevo.omit({ email: true }).extend({
  id: uuid,
  activo: z.boolean(),
});

export const esquemaKpi = z.object({
  codigo: z.string().regex(/^[a-z0-9_]{2,40}$/, "KPI inválido."),
  nombre: z.string().trim().min(2, "Escribe el nombre.").max(80),
  definicion: z.string().trim().min(5, "Escribe la definición para un gerente.").max(600),
  formula_texto: z.string().trim().min(2, "Escribe la fórmula en texto.").max(300),
  sentido: z.enum(SENTIDOS, { message: "Elige el sentido." }),
  umbral_alerta: z.string().trim().optional().or(z.literal("")),
  umbral_ok: z.string().trim().optional().or(z.literal("")),
  activo: z.boolean(),
});

/** Roles que deben tener empresas asignadas para ver algo. */
export function necesitaEmpresas(rol: (typeof ROLES)[number]): boolean {
  return rol === "gerente" || rol === "contador";
}
