import type { Metadata } from "next";
import Link from "next/link";
import { requerirRol } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/server";
import { formatearPeriodo, type UnidadKpi } from "@/lib/formato";
import { periodoDeReporte, periodoDesdeMes, periodosAlrededor } from "@/lib/periodos";
import { FiltrosGestion } from "@/components/gestion/filtros";
import { FilaMeta, type KpiParaMeta } from "@/components/admin/fila-meta";

export const metadata: Metadata = { title: "Metas" };

/** Mismo orden que el tablero de gestión. */
const ORDEN_KPI = [
  "ingresos", "costos_gastos", "excedente", "pct_costos_ingresos",
  "recaudo_total", "eficiencia_recaudo", "pagos", "flujo_neto",
  "cartera_total", "var_cartera", "concentracion_top5",
  "personal_ingresos", "personal_retiros",
];

export default async function PaginaMetas({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requerirRol("admin");
  const params = await searchParams;
  const supabase = await crearClienteServidor();

  const { data: empresas } = await supabase.from("empresas").select("id, nombre, slug, es_demo").eq("activa", true).order("es_demo").order("nombre");
  const lista = empresas ?? [];
  const slug = typeof params.empresa === "string" ? params.empresa : "";
  const empresa = lista.find((e) => e.slug === slug) ?? lista[0];
  const periodos = periodosAlrededor(3, 12);
  const periodo = periodoDesdeMes(params.mes) ?? periodoDeReporte();
  if (!periodos.includes(periodo)) periodos.unshift(periodo);

  if (!empresa) {
    return <p className="text-sm text-gris-texto">No hay empresas activas.</p>;
  }

  const [defsRes, metasRes] = await Promise.all([
    supabase.from("kpi_definiciones").select("codigo, nombre, unidad, sentido").eq("activo", true),
    supabase.from("metas").select("kpi_codigo, valor, nota").eq("empresa_id", empresa.id).eq("periodo", periodo),
  ]);
  const metas = new Map((metasRes.data ?? []).map((m) => [m.kpi_codigo, m]));
  const kpis: KpiParaMeta[] = (defsRes.data ?? [])
    .map((d) => ({
      codigo: d.codigo,
      nombre: d.nombre,
      unidad: d.unidad as UnidadKpi,
      sentido: d.sentido as KpiParaMeta["sentido"],
      valor: metas.has(d.codigo) ? Number(metas.get(d.codigo)!.valor) : null,
      nota: metas.get(d.codigo)?.nota ?? null,
    }))
    .sort((a, b) => (ORDEN_KPI.indexOf(a.codigo) + 1 || 99) - (ORDEN_KPI.indexOf(b.codigo) + 1 || 99));

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="rotulo">
            <Link href="/admin" className="hover:underline">
              Administración
            </Link>{" "}
            · Metas
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-navy sm:text-3xl">
            Metas de {empresa.nombre} · {formatearPeriodo(periodo)}
          </h2>
          <p className="mt-1 text-sm text-gris-texto">
            Escribe el valor en la unidad indicada (COP millones, %, veces, días o personas). El semáforo compara contra esta meta; sin meta, el indicador queda en gris.
          </p>
          {empresa.es_demo ? <span className="chip chip-turquesa mt-2">Datos de demostración</span> : null}
        </div>
        <div className="tarjeta px-3 py-2">
          <FiltrosGestion empresas={lista} empresaSlug={empresa.slug} periodos={periodos} periodo={periodo} ruta="/admin/metas" />
        </div>
      </section>

      <section className="tarjeta p-5">
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="tabla min-w-[720px]">
            <thead>
              <tr>
                <th>Indicador</th>
                <th>Estado</th>
                <th>Meta del mes</th>
              </tr>
            </thead>
            <tbody>
              {kpis.map((k) => (
                <FilaMeta key={k.codigo} kpi={k} empresaId={empresa.id} periodo={periodo} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
