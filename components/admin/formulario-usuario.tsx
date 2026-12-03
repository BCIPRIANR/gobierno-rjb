"use client";

import { useActionState, useState } from "react";
import { actualizarUsuario, crearUsuario, estadoInicialAccion, restablecerContrasena } from "@/app/(app)/admin/acciones";
import { ROLES } from "@/lib/admin/validacion";
import { NOMBRE_ROL } from "@/lib/roles";
import { MensajeAccion } from "./mensaje";

export type EmpresaOpcion = { id: string; nombre: string; es_demo: boolean };

export type UsuarioFila = {
  id: string;
  nombre: string;
  email: string;
  rol: (typeof ROLES)[number];
  telefono_whatsapp: string | null;
  activo: boolean;
  empresas: string[];
};

function CamposUsuario({ empresas, usuario }: { empresas: EmpresaOpcion[]; usuario?: UsuarioFila }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-navy">Nombre</span>
          <input name="nombre" required defaultValue={usuario?.nombre ?? ""} className="campo h-10 text-sm" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-navy">Rol</span>
          <select name="rol" defaultValue={usuario?.rol ?? "contador"} className="campo h-10 text-sm">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {NOMBRE_ROL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-navy">WhatsApp (E.164 sin +)</span>
          <input name="telefono_whatsapp" inputMode="numeric" placeholder="573001234567" defaultValue={usuario?.telefono_whatsapp ?? ""} className="campo h-10 text-sm" />
        </label>
        {usuario ? (
          <label className="flex items-center gap-2 pt-5 text-sm text-navy">
            <input type="checkbox" name="activo" defaultChecked={usuario.activo} className="accent-azul" />
            Activo
          </label>
        ) : null}
      </div>
      <fieldset>
        <legend className="text-xs font-medium text-navy">Empresas asignadas (gerente y contador)</legend>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
          {empresas.map((e) => (
            <label key={e.id} className="flex items-center gap-1.5 text-sm text-navy">
              <input type="checkbox" name="empresas" value={e.id} defaultChecked={usuario?.empresas.includes(e.id) ?? false} className="accent-azul" />
              {e.nombre}
              {e.es_demo ? <span className="text-xs text-turquesa">(demo)</span> : null}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

export function FormularioNuevoUsuario({ empresas }: { empresas: EmpresaOpcion[] }) {
  const [estado, accion, enviando] = useActionState(crearUsuario, estadoInicialAccion);
  return (
    <form action={accion} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-navy">Correo</span>
        <input name="email" type="email" required className="campo h-10 text-sm" />
      </label>
      <CamposUsuario empresas={empresas} />
      <MensajeAccion estado={estado} />
      <button type="submit" disabled={enviando} className="boton boton-primario self-start">
        {enviando ? "Creando…" : "Crear usuario"}
      </button>
    </form>
  );
}

export function FilaUsuario({ usuario, empresas, esActual }: { usuario: UsuarioFila; empresas: EmpresaOpcion[]; esActual: boolean }) {
  const [editando, setEditando] = useState(false);
  const [estado, accion, enviando] = useActionState(actualizarUsuario, estadoInicialAccion);
  const [estadoClave, accionClave, generando] = useActionState(restablecerContrasena, estadoInicialAccion);
  const nombresEmpresas = empresas.filter((e) => usuario.empresas.includes(e.id)).map((e) => e.nombre);

  return (
    <>
      <tr className={usuario.activo ? "" : "text-gris-texto"}>
        <td>
          <div className="font-medium text-navy">
            {usuario.nombre}
            {esActual ? <span className="ml-2 text-xs text-gris-texto">(tú)</span> : null}
          </div>
          <div className="text-xs text-gris-texto">{usuario.email}</div>
        </td>
        <td>{NOMBRE_ROL[usuario.rol]}</td>
        <td className="text-xs">{usuario.telefono_whatsapp ?? "—"}</td>
        <td className="text-xs">{nombresEmpresas.length > 0 ? nombresEmpresas.join(", ") : usuario.rol === "founder" || usuario.rol === "admin" ? "Todas" : "—"}</td>
        <td>{usuario.activo ? <span className="chip chip-turquesa">Activo</span> : <span className="chip chip-gris">Inactivo</span>}</td>
        <td className="whitespace-nowrap">
          <button type="button" onClick={() => setEditando((v) => !v)} className="text-xs font-semibold text-azul hover:underline">
            {editando ? "Cerrar" : "Editar"}
          </button>
          <form action={accionClave} className="mt-1">
            <input type="hidden" name="id" value={usuario.id} />
            <button type="submit" disabled={generando} className="text-xs text-gris-texto hover:text-navy hover:underline">
              {generando ? "Generando…" : "Nueva contraseña"}
            </button>
          </form>
        </td>
      </tr>
      {editando || estadoClave.mensaje ? (
        <tr>
          <td colSpan={6} className="bg-gris-fondo/60">
            <div className="flex flex-col gap-3 py-1">
              <MensajeAccion estado={estadoClave} />
              {editando ? (
                <form action={accion} className="flex flex-col gap-3">
                  <input type="hidden" name="id" value={usuario.id} />
                  <CamposUsuario empresas={empresas} usuario={usuario} />
                  <MensajeAccion estado={estado} />
                  <button type="submit" disabled={enviando} className="boton boton-primario self-start">
                    {enviando ? "Guardando…" : "Guardar cambios"}
                  </button>
                </form>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
