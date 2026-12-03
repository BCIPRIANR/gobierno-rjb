"use client";

import { useActionState, useState } from "react";
import { estadoInicialAccion, guardarKpi } from "@/app/(app)/admin/acciones";
import { SENTIDOS } from "@/lib/admin/validacion";
import { MensajeAccion } from "./mensaje";

export type KpiFila = {
  codigo: string;
  nombre: string;
  definicion: string;
  formula_texto: string;
  unidad: string;
  sentido: (typeof SENTIDOS)[number];
  periodicidad: string;
  umbral_alerta: number | null;
  umbral_ok: number | null;
  activo: boolean;
  fuente: string;
  version: number;
};

const SENTIDO_TEXTO: Record<(typeof SENTIDOS)[number], string> = { mayor_mejor: "Más es mejor", menor_mejor: "Menos es mejor", neutro: "Neutro (sin semáforo)" };

export function FilaKpi({ kpi }: { kpi: KpiFila }) {
  const [editando, setEditando] = useState(false);
  const [estado, accion, enviando] = useActionState(guardarKpi, estadoInicialAccion);

  return (
    <>
      <tr className={kpi.activo ? "" : "text-gris-texto"}>
        <td>
          <div className="font-medium text-navy">{kpi.nombre}</div>
          <div className="text-xs text-gris-texto">
            <code>{kpi.codigo}</code> · {kpi.unidad} · v{kpi.version}
          </div>
        </td>
        <td className="max-w-[360px] text-xs">{kpi.definicion}</td>
        <td className="text-xs">{SENTIDO_TEXTO[kpi.sentido]}</td>
        <td>{kpi.activo ? <span className="chip chip-turquesa">Activo</span> : <span className="chip chip-gris">Inactivo</span>}</td>
        <td>
          <button type="button" onClick={() => setEditando((v) => !v)} className="text-xs font-semibold text-azul hover:underline">
            {editando ? "Cerrar" : "Editar"}
          </button>
        </td>
      </tr>
      {editando ? (
        <tr>
          <td colSpan={5} className="bg-gris-fondo/60">
            <form action={accion} className="flex flex-col gap-3 py-1">
              <input type="hidden" name="codigo" value={kpi.codigo} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-navy">Nombre</span>
                  <input name="nombre" required defaultValue={kpi.nombre} className="campo h-10 text-sm" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-navy">Sentido</span>
                  <select name="sentido" defaultValue={kpi.sentido} className="campo h-10 text-sm">
                    {SENTIDOS.map((s) => (
                      <option key={s} value={s}>
                        {SENTIDO_TEXTO[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-xs font-medium text-navy">Definición (para un gerente)</span>
                  <textarea name="definicion" required rows={2} defaultValue={kpi.definicion} className="campo h-auto py-2 text-sm" />
                </label>
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="text-xs font-medium text-navy">Fórmula en texto</span>
                  <input name="formula_texto" required defaultValue={kpi.formula_texto} className="campo h-10 text-sm" />
                  <span className="text-xs text-gris-texto">Solo documenta: el cálculo real está en el código (lib/kpi/calcular.ts) y cambia con su versión.</span>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-navy">Umbral de alerta</span>
                  <input name="umbral_alerta" inputMode="decimal" defaultValue={kpi.umbral_alerta ?? ""} className="campo h-10 text-sm" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-navy">Umbral OK</span>
                  <input name="umbral_ok" inputMode="decimal" defaultValue={kpi.umbral_ok ?? ""} className="campo h-10 text-sm" />
                </label>
                <label className="flex items-center gap-2 text-sm text-navy">
                  <input type="checkbox" name="activo" defaultChecked={kpi.activo} className="accent-azul" />
                  Activo (aparece en el tablero y el informe)
                </label>
              </div>
              <MensajeAccion estado={estado} />
              <button type="submit" disabled={enviando} className="boton boton-primario self-start">
                {enviando ? "Guardando…" : "Guardar definición"}
              </button>
            </form>
          </td>
        </tr>
      ) : null}
    </>
  );
}
