import type { Acumulado, Variacion } from "@/lib/kpi/comparar";
import {
  formatearEntero,
  formatearPorcentaje,
  formatearPuntosPorcentuales,
  formatearValorKpi,
  formatearVariacion,
  type UnidadKpi,
} from "@/lib/formato";
import { MiniTendencia } from "./graficos";
import { evaluarSemaforo } from "@/lib/kpi/semaforo";
import { ESTADO_TEXTO, PuntoSemaforo } from "@/components/informes/semaforo";

export type Sentido = "mayor_mejor" | "menor_mejor" | "neutro";
export type EstadoDato = "real" | "calculado" | "meta" | "nd";

export type DatosTarjeta = {
  codigo: string;
  nombre: string;
  definicion: string;
  fuente: string;
  unidad: UnidadKpi;
  sentido: Sentido;
  valor: number | null;
  estado: EstadoDato;
  motivoNd: string | null;
  variacion: Variacion;
  acumulado: Acumulado;
  meta: number | null;
  serie: (number | null)[];
  mesActual: number;
};

const CHIP_ESTADO: Record<EstadoDato, { texto: string; clase: string }> = {
  real: { texto: "Real", clase: "chip chip-azul" },
  calculado: { texto: "Calculado", clase: "chip chip-turquesa" },
  meta: { texto: "Meta", clase: "chip chip-navy" },
  nd: { texto: "N/D", clase: "chip chip-gris" },
};

const UNIDAD_TEXTO: Record<UnidadKpi, string> = { cop: "COP millones", pct: "porcentaje", x: "veces", dias: "días", personas: "personas" };

/** Mejora / deterioro según el sentido del KPI. El rojo solo marca deterioro. */
function claseVariacion(valor: number, sentido: Sentido): string {
  if (valor === 0 || sentido === "neutro") return "text-gris-texto";
  const mejora = sentido === "mayor_mejor" ? valor > 0 : valor < 0;
  return mejora ? "text-turquesa" : "text-rojo";
}

function textoVariacion(v: Variacion, unidad: UnidadKpi): string {
  switch (v.tipo) {
    case "relativa":
      return formatearVariacion(v.valor);
    case "puntos":
      return formatearPuntosPorcentuales(v.valor);
    case "absoluta":
      return `${v.valor > 0 ? "+" : ""}${unidad === "personas" ? formatearEntero(v.valor) : formatearValorKpi(v.valor, unidad)}`;
    case "nd":
      return "N/D";
  }
}

function flecha(v: Variacion): string {
  if (v.tipo === "nd" || v.valor === 0) return "";
  return v.valor > 0 ? "▲ " : "▼ ";
}

export function TarjetaKpi({ d }: { d: DatosTarjeta }) {
  const chip = CHIP_ESTADO[d.estado];
  const esNd = d.estado === "nd" || d.valor === null;
  const semaforo = evaluarSemaforo({ codigo: d.codigo, valor: esNd ? null : d.valor, meta: d.meta, sentido: d.sentido });
  const conSemaforo = semaforo.color === "verde" || semaforo.color === "amarillo" || semaforo.color === "rojo";

  return (
    <article className="tarjeta tarjeta-interactiva flex flex-col gap-3 p-4 sm:p-5" title={`${d.definicion} · Fuente: ${d.fuente}`}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium text-gris-texto">{d.nombre}</h3>
          <p className="rotulo mt-0.5">{UNIDAD_TEXTO[d.unidad]}</p>
        </div>
        <span className={chip.clase}>{chip.texto}</span>
      </header>

      <div>
        <p className={`cifra ${esNd ? "text-2xl text-gris-suave" : "text-[1.85rem] sm:text-[2rem]"}`}>{esNd ? "N/D" : formatearValorKpi(d.valor as number, d.unidad)}</p>
        {esNd ? (
          <p className="mt-2 rounded-lg bg-gris-fondo px-2.5 py-1.5 text-xs leading-snug text-gris-texto">{d.motivoNd ?? "Sin dato."}</p>
        ) : (
          <p className="mt-1.5 text-sm">
            <span className={`font-semibold ${d.variacion.tipo === "nd" ? "text-gris-suave" : claseVariacion(d.variacion.valor, d.sentido)}`}>
              {flecha(d.variacion)}
              {textoVariacion(d.variacion, d.unidad)}
            </span>
            <span className="text-gris-suave"> vs mes anterior</span>
          </p>
        )}
      </div>

      <MiniTendencia serie={d.serie} mesActual={d.mesActual} />

      <dl className="grid grid-cols-3 gap-2 border-t border-gris-borde pt-3">
        <Dato etiqueta="Acumulado" valor={textoAcumulado(d.acumulado, d.unidad)} />
        <Dato etiqueta="Prom. mensual" valor={d.acumulado.tipo === "suma" ? formatearValorKpi(d.acumulado.promedio, d.unidad) : "—"} />
        <Dato etiqueta="Meta" valor={textoMeta(d)} />
      </dl>

      {conSemaforo ? (
        <div className="-mt-1 flex items-center gap-1.5 text-xs text-navy" title={semaforo.motivo}>
          <PuntoSemaforo color={semaforo.color} />
          <span className="font-medium">{ESTADO_TEXTO[semaforo.color]}</span>
          {semaforo.cumplimiento !== null ? <span className="text-gris-suave">· {formatearPorcentaje(semaforo.cumplimiento)} de la meta</span> : null}
        </div>
      ) : null}
    </article>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="min-w-0">
      <dt className="rotulo truncate">{etiqueta}</dt>
      <dd className="mt-0.5 truncate text-xs font-semibold text-navy" title={valor}>
        {valor}
      </dd>
    </div>
  );
}

function textoAcumulado(a: Acumulado, unidad: UnidadKpi): string {
  switch (a.tipo) {
    case "suma":
    case "razon":
      return formatearValorKpi(a.valor, unidad);
    case "ninguno":
      return "No aplica";
    case "nd":
      return "N/D";
  }
}

function textoMeta(d: DatosTarjeta): string {
  if (d.meta === null) return "Sin meta";
  return formatearValorKpi(d.meta, d.unidad);
}
