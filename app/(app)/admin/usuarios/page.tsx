import type { Metadata } from "next";
import Link from "next/link";
import { requerirRol } from "@/lib/auth";
import { crearClienteServidor } from "@/lib/supabase/server";
import { FilaUsuario, FormularioNuevoUsuario, type UsuarioFila } from "@/components/admin/formulario-usuario";

export const metadata: Metadata = { title: "Usuarios" };

export default async function PaginaUsuarios() {
  const actual = await requerirRol("admin");
  const supabase = await crearClienteServidor();
  const [empresasRes, perfilesRes, asignacionesRes] = await Promise.all([
    supabase.from("empresas").select("id, nombre, es_demo").eq("activa", true).order("es_demo").order("nombre"),
    supabase.from("perfiles").select("id, nombre, email, rol, telefono_whatsapp, activo").order("activo", { ascending: false }).order("rol").order("nombre"),
    supabase.from("usuario_empresa").select("usuario_id, empresa_id"),
  ]);
  const empresas = empresasRes.data ?? [];
  const asignaciones = new Map<string, string[]>();
  for (const a of asignacionesRes.data ?? []) {
    asignaciones.set(a.usuario_id, [...(asignaciones.get(a.usuario_id) ?? []), a.empresa_id]);
  }
  const usuarios: UsuarioFila[] = (perfilesRes.data ?? []).map((p) => ({ ...p, empresas: asignaciones.get(p.id) ?? [] }));

  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className="rotulo">
          <Link href="/admin" className="hover:underline">
            Administración
          </Link>{" "}
          · Usuarios
        </p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight text-navy sm:text-3xl">Usuarios y empresas asignadas</h2>
        <p className="mt-1 text-sm text-gris-texto">
          Founder y administrador ven todas las empresas. Gerentes y contadores solo las asignadas. La contraseña inicial se muestra una sola vez.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <section className="tarjeta p-5">
          <h3 className="text-base font-semibold text-navy">Nuevo usuario</h3>
          <div className="mt-4">
            <FormularioNuevoUsuario empresas={empresas} />
          </div>
        </section>

        <section className="tarjeta p-5">
          <h3 className="text-base font-semibold text-navy">Usuarios ({usuarios.length})</h3>
          <div className="-mx-5 mt-3 overflow-x-auto px-5">
            <table className="tabla min-w-[760px]">
              <thead>
                <tr>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>WhatsApp</th>
                  <th>Empresas</th>
                  <th>Estado</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {usuarios.map((u) => (
                  <FilaUsuario key={u.id} usuario={u} empresas={empresas} esActual={u.id === actual.id} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
