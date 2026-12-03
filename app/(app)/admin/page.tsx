import type { Metadata } from "next";
import Link from "next/link";
import { requerirRol } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/server";
import { formatearFechaHora } from "@/lib/formato";

export const metadata: Metadata = { title: "Administración" };

const DETALLE_TIPO: Record<string, string> = {
  meta: "Meta guardada",
  meta_eliminada: "Meta quitada",
  usuario_creado: "Usuario creado",
  usuario_actualizado: "Usuario actualizado",
  contrasena_restablecida: "Contraseña restablecida",
  kpi_actualizado: "Definición de KPI actualizada",
};

export default async function PaginaAdmin() {
  await requerirRol("admin");
  const supabase = await crearClienteServidor();
  const [usuarios, metas, kpis, cambios] = await Promise.all([
    supabase.from("perfiles").select("id", { count: "exact", head: true }).eq("activo", true),
    supabase.from("metas").select("empresa_id", { count: "exact", head: true }),
    supabase.from("kpi_definiciones").select("codigo", { count: "exact", head: true }).eq("activo", true),
    supabase.from("auditoria").select("id, entidad, detalle, creado_en, usuario_id").eq("accion", "cambio_configuracion").order("creado_en", { ascending: false }).limit(8),
  ]);

  const secciones = [
    { href: "/admin/metas", titulo: "Metas", cifra: metas.count ?? 0, texto: "metas definidas", descripcion: "Por empresa, KPI y mes. Alimentan el semáforo del tablero y del informe de Junta." },
    { href: "/admin/usuarios", titulo: "Usuarios", cifra: usuarios.count ?? 0, texto: "usuarios activos", descripcion: "Cuentas, roles, WhatsApp y empresas asignadas a gerentes y contadores." },
    { href: "/admin/kpi", titulo: "Definiciones de KPI", cifra: kpis.count ?? 0, texto: "KPI activos", descripcion: "Nombre, definición, sentido y umbrales de cada indicador." },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className="rotulo">Administración</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-navy sm:text-3xl">Configuración del sistema</h2>
        <p className="mt-1 text-sm text-gris-texto">Todo cambio pasa por el servidor y queda en la auditoría.</p>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        {secciones.map((s) => (
          <Link key={s.href} href={s.href} className="tarjeta tarjeta-interactiva flex flex-col gap-2 p-5">
            <p className="rotulo">{s.titulo}</p>
            <p className="cifra text-3xl">
              {s.cifra} <span className="text-sm font-normal text-gris-texto">{s.texto}</span>
            </p>
            <p className="text-sm text-gris-texto">{s.descripcion}</p>
            <span className="mt-auto text-sm font-medium text-azul">Abrir →</span>
          </Link>
        ))}
      </div>

      <section className="tarjeta p-5">
        <h3 className="text-base font-semibold text-navy">Últimos cambios de configuración</h3>
        {(cambios.data ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-gris-texto">Aún no hay cambios registrados.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gris-borde/70">
            {(cambios.data ?? []).map((c) => {
              const d = c.detalle && typeof c.detalle === "object" && !Array.isArray(c.detalle) ? (c.detalle as Record<string, unknown>) : {};
              const tipo = typeof d.tipo === "string" ? d.tipo : "";
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="chip chip-azul">{c.entidad ?? "—"}</span>
                  <span className="flex-1 text-navy">{DETALLE_TIPO[tipo] ?? tipo}</span>
                  <span className="text-xs text-gris-texto">{formatearFechaHora(c.creado_en)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
