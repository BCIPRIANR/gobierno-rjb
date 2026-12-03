"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatearCOPMillones } from "@/lib/formato";

/** Punto mensual para los gráficos: `null` = N/D (no se dibuja, no es 0). */
export type PuntoMes = { mes: string; a: number | null; b: number | null };

export const COLORES = {
  navy: "#0A2342",
  azul: "#0B5CAD",
  azulClaro: "#7FB0E6",
  turquesa: "#179E8F",
  gris: "#A9B2BE",
  grisOscuro: "#5B6573",
  rojo: "#C93A3A",
  borde: "#E3E7EC",
  fondo: "#F4F6F9",
};

function ejeMillones(v: number): string {
  const m = v / 1_000_000;
  return `${Math.abs(m) >= 1000 ? `${(m / 1000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} mil` : Math.round(m).toLocaleString("es-CO")}`;
}

function valorTooltip(v: unknown): string {
  return typeof v === "number" ? formatearCOPMillones(v) : "N/D";
}

const estiloTooltip = {
  contentStyle: { borderRadius: 10, border: `1px solid ${COLORES.borde}`, boxShadow: "0 4px 14px rgba(10,35,66,0.12)", fontSize: 12, padding: "8px 10px" },
  labelStyle: { color: COLORES.grisOscuro, fontWeight: 600, marginBottom: 4 },
  itemStyle: { padding: 0 },
};

const ejes = {
  x: { tickLine: false, axisLine: false, fontSize: 11, stroke: COLORES.grisOscuro, dy: 6 },
  y: { tickLine: false, axisLine: false, fontSize: 11, stroke: COLORES.grisOscuro, width: 44 },
};

function LeyendaPills(props: { payload?: { value: string; color: string }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap justify-end gap-3 text-[11px] text-gris-texto">
      {(props.payload ?? []).map((p) => (
        <li key={p.value} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
          {p.value}
        </li>
      ))}
    </ul>
  );
}

/** Dos series en barras agrupadas (p. ej. ingresos vs costos). */
export function GraficoBarrasPareadas({
  datos,
  etiquetaA,
  etiquetaB,
  colorA = COLORES.azul,
  colorB = COLORES.gris,
}: {
  datos: PuntoMes[];
  etiquetaA: string;
  etiquetaB: string;
  colorA?: string;
  colorB?: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={datos} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barGap={3} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={COLORES.borde} strokeDasharray="3 3" />
        <XAxis dataKey="mes" {...ejes.x} />
        <YAxis tickFormatter={ejeMillones} {...ejes.y} />
        <Tooltip formatter={valorTooltip} {...estiloTooltip} cursor={{ fill: COLORES.fondo }} />
        <Legend verticalAlign="top" content={<LeyendaPills />} />
        <Bar dataKey="a" name={etiquetaA} fill={colorA} radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="b" name={etiquetaB} fill={colorB} radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Una serie en barras; las negativas van en rojo (deterioro). */
export function GraficoBarrasSigno({ datos, etiqueta }: { datos: PuntoMes[]; etiqueta: string }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={datos} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barCategoryGap="35%">
        <CartesianGrid vertical={false} stroke={COLORES.borde} strokeDasharray="3 3" />
        <XAxis dataKey="mes" {...ejes.x} />
        <YAxis tickFormatter={ejeMillones} {...ejes.y} />
        <Tooltip formatter={valorTooltip} {...estiloTooltip} cursor={{ fill: COLORES.fondo }} />
        <ReferenceLine y={0} stroke={COLORES.grisOscuro} />
        <Bar dataKey="a" name={etiqueta} radius={[4, 4, 0, 0]} maxBarSize={36}>
          {datos.map((d) => (
            <Cell key={d.mes} fill={d.a !== null && d.a < 0 ? COLORES.rojo : COLORES.turquesa} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Una serie en área (saldos, p. ej. cartera). */
export function GraficoLinea({ datos, etiqueta }: { datos: PuntoMes[]; etiqueta: string }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={datos} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="areaNavy" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={COLORES.azul} stopOpacity={0.18} />
            <stop offset="100%" stopColor={COLORES.azul} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={COLORES.borde} strokeDasharray="3 3" />
        <XAxis dataKey="mes" {...ejes.x} />
        <YAxis tickFormatter={ejeMillones} {...ejes.y} domain={["auto", "auto"]} />
        <Tooltip formatter={valorTooltip} {...estiloTooltip} />
        <Area type="monotone" dataKey="a" name={etiqueta} stroke={COLORES.azul} strokeWidth={2.2} fill="url(#areaNavy)" dot={{ r: 3, fill: COLORES.azul, strokeWidth: 0 }} connectNulls={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Mini tendencia de 12 meses para una tarjeta KPI (línea + área tenue). */
export function MiniTendencia({ serie, mesActual }: { serie: (number | null)[]; mesActual: number }) {
  const datos = serie.map((v, i) => ({ i: i + 1, v }));
  const hayDatos = serie.some((v) => v !== null);
  if (!hayDatos) return <div className="h-11 rounded-md bg-gris-fondo/70" aria-hidden />;
  return (
    <ResponsiveContainer width="100%" height={44}>
      <LineChart data={datos} margin={{ top: 4, right: 2, left: 2, bottom: 2 }}>
        <ReferenceLine x={mesActual} stroke={COLORES.borde} strokeWidth={2} />
        <Line type="monotone" dataKey="v" stroke={COLORES.azul} strokeWidth={1.8} dot={false} isAnimationActive={false} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}
