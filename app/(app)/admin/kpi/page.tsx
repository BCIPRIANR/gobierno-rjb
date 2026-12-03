import type { Metadata } from "next";
import Link from "next/link";
import { requerirRol } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/server";
import { FilaKpi, type KpiFila } from "@/components/admin/fila-kpi";

export const metadata: Metadata = { title: "Definiciones de KPI" };

export default async function PaginaKpi() {
  await requerirRol("admin");
  const supabase = await crearClienteServidor();
  const { data } = await supabase
    .from("kpi_definiciones")
    .select("codigo, nombre, definicion, formula_texto, unidad, sentido, periodicidad, umbral_alerta, umbral_ok, activo, fuente, version")
    .order("activo", { ascending: false })
    .order("nombre");
  const kpis: KpiFila[] = (data ?? []).map((k) => ({
    ...k,
    sentido: k.sentido as KpiFila["sentido"],
    umbral_alerta: k.umbral_alerta === null ? null : Number(k.umbral_alerta),
    umbral_ok: k.umbral_ok === null ? null : Number(k.umbral_ok),
  }));

  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className="rotulo">
          <Link href="/admin" className="hover:underline">
            Administración
          </Link>{" "}
          · Definiciones de KPI
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-navy sm:text-3xl">Definiciones de KPI</h2>
        <p className="mt-1 text-sm text-gris-texto">
          El analista fija nombre, definición, sentido y umbrales. Las fórmulas se calculan en el código con su versión; aquí solo se documentan.
        </p>
      </section>

      <section className="tarjeta p-5">
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="tabla min-w-[820px]">
            <thead>
              <tr>
                <th>Indicador</th>
                <th>Definición</th>
                <th>Sentido</th>
                <th>Estado</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {kpis.map((k) => (
                <FilaKpi key={k.codigo} kpi={k} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
