"use client";

import { useActionState } from "react";
import { estadoInicialAccion, guardarMeta, quitarMeta } from "@/app/(app)/admin/acciones";
import { ETIQUETA_UNIDAD_META, metaDesdeBase } from "@/lib/admin/validacion";
import type { UnidadKpi } from "@/lib/formato";

export type KpiParaMeta = {
  codigo: string;
  nombre: string;
  unidad: UnidadKpi;
  sentido: "mayor_mejor" | "menor_mejor" | "neutro";
  /** Meta vigente en la base (pesos, fracción…) o null. */
  valor: number | null;
  nota: string | null;
};

const SENTIDO_TEXTO = { mayor_mejor: "Más es mejor", menor_mejor: "Menos es mejor", neutro: "Sin semáforo" } as const;

/** Formato de edición: coma decimal, sin separador de miles para que el input sea editable. */
function textoEditable(valor: number | null, unidad: UnidadKpi): string {
  if (valor === null) return "";
  const v = metaDesdeBase(valor, unidad);
  return (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, "")).replace(".", ",");
}

export function FilaMeta({ kpi, empresaId, periodo }: { kpi: KpiParaMeta; empresaId: string; periodo: string }) {
  const [estado, guardar, guardando] = useActionState(guardarMeta, estadoInicialAccion);
  const [estadoQuitar, quitar, quitando] = useActionState(quitarMeta, estadoInicialAccion);
  const mensaje = estadoQuitar.mensaje ? estadoQuitar : estado;
  const idForm = `meta-${kpi.codigo}`;

  return (
    <tr>
      <td>
        <div className="font-medium text-navy">{kpi.nombre}</div>
        <div className="text-xs text-gris-texto">
          {ETIQUETA_UNIDAD_META[kpi.unidad]} · {SENTIDO_TEXTO[kpi.sentido]}
        </div>
      </td>
      <td className="num">{kpi.valor === null ? <span className="chip chip-gris">Sin meta</span> : <span className="chip chip-navy">Definida</span>}</td>
      <td>
        <form id={idForm} action={guardar} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="empresa_id" value={empresaId} />
          <input type="hidden" name="kpi_codigo" value={kpi.codigo} />
          <input type="hidden" name="periodo" value={periodo.slice(0, 7)} />
          <input
            name="valor"
            inputMode="decimal"
            defaultValue={textoEditable(kpi.valor, kpi.unidad)}
            placeholder={kpi.unidad === "cop" ? "p. ej. 8.000,5" : kpi.unidad === "pct" ? "p. ej. 43,3" : "valor"}
            aria-label={`Meta de ${kpi.nombre}`}
            className="campo h-9 w-36 text-sm"
            disabled={kpi.sentido === "neutro"}
          />
          <input name="nota" defaultValue={kpi.nota ?? ""} placeholder="Nota (opcional)" aria-label="Nota" className="campo h-9 w-48 text-sm" />
          <button type="submit" disabled={guardando || kpi.sentido === "neutro"} className="boton boton-primario h-9 px-3 text-xs">
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </form>
        {kpi.valor !== null ? (
          <form action={quitar} className="mt-1">
            <input type="hidden" name="empresa_id" value={empresaId} />
            <input type="hidden" name="kpi_codigo" value={kpi.codigo} />
            <input type="hidden" name="periodo" value={periodo.slice(0, 7)} />
            <button type="submit" disabled={quitando} className="text-xs text-gris-texto hover:text-rojo hover:underline">
              {quitando ? "Quitando…" : "Quitar meta"}
            </button>
          </form>
        ) : null}
        {mensaje.mensaje ? <p className={`mt-1 text-xs ${mensaje.tipo === "exito" ? "text-turquesa" : "text-rojo"}`}>{mensaje.mensaje}</p> : null}
        {kpi.sentido === "neutro" ? <p className="mt-1 text-xs text-gris-texto">Este indicador no lleva meta ni semáforo.</p> : null}
      </td>
    </tr>
  );
}
