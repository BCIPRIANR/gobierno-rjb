"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { crearClienteServidor } from "@/lib/supabase/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { registrarAuditoria } from "@/lib/auditoria";
import { log } from "@/lib/log";
import type { UnidadKpi } from "@/lib/formato";
import {
  esquemaKpi,
  esquemaMeta,
  esquemaQuitarMeta,
  esquemaUsuarioEditar,
  esquemaUsuarioNuevo,
  leerNumero,
  metaABase,
  necesitaEmpresas,
} from "@/lib/admin/validacion";

export type EstadoAccion = { tipo: "exito" | "error" | null; mensaje: string | null; secreto?: string | null };

const inicial: EstadoAccion = { tipo: null, mensaje: null };
const falla = (mensaje: string): EstadoAccion => ({ tipo: "error", mensaje });
const exito = (mensaje: string, secreto?: string): EstadoAccion => ({ tipo: "exito", mensaje, secreto: secreto ?? null });

type Autorizacion = { ok: true; usuarioId: string } | { ok: false; error: string };

/** Solo un administrador activo. Se verifica en cada acción, no solo en la página. */
async function autorizarAdmin(): Promise<Autorizacion> {
  const supabase = await crearClienteServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  const { data: perfil } = await supabase.from("perfiles").select("rol, activo").eq("id", user.id).maybeSingle();
  if (!perfil || !perfil.activo || perfil.rol !== "admin") return { ok: false, error: "Solo un administrador puede hacer este cambio." };
  return { ok: true, usuarioId: user.id };
}

function primerError(e: { issues: { message: string }[] }): string {
  return e.issues[0]?.message ?? "Revisa los datos del formulario.";
}

/** Contraseña inicial legible (16 caracteres); el admin la entrega por un canal seguro. */
function generarContrasena(): string {
  return randomBytes(12).toString("base64url").slice(0, 16);
}

// ---------------------------------------------------------------------------
// Metas (por empresa, KPI y periodo). Las define el analista; el sistema nunca las inventa.
// ---------------------------------------------------------------------------

export async function guardarMeta(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);

  const campos = esquemaMeta.safeParse({
    empresa_id: formData.get("empresa_id"),
    kpi_codigo: formData.get("kpi_codigo"),
    periodo: formData.get("periodo"),
    valor: formData.get("valor"),
    nota: formData.get("nota") ?? "",
  });
  if (!campos.success) return falla(primerError(campos.error));
  const { empresa_id, kpi_codigo, periodo, nota } = campos.data;

  const admin = crearClienteAdmin();
  const { data: kpi } = await admin.from("kpi_definiciones").select("unidad").eq("codigo", kpi_codigo).maybeSingle();
  if (!kpi) return falla("El KPI no existe.");
  const escrito = leerNumero(campos.data.valor);
  if (escrito === null) return falla("El valor de la meta no es un número. Usa coma para decimales, p. ej. 8.000,5.");
  const valor = metaABase(escrito, kpi.unidad as UnidadKpi);

  const { error } = await admin.from("metas").upsert(
    { empresa_id, kpi_codigo, periodo, valor, aprobada: true, definida_por: auth.usuarioId, nota: nota || null },
    { onConflict: "empresa_id,kpi_codigo,periodo" },
  );
  if (error) {
    log.error("admin.meta", { paso: "admin.meta.guardar", empresa_id, codigo: error.code });
    return falla("No se pudo guardar la meta. Intenta de nuevo.");
  }
  await registrarAuditoria({
    usuarioId: auth.usuarioId,
    accion: "cambio_configuracion",
    entidad: "metas",
    entidadId: `${empresa_id}:${kpi_codigo}:${periodo}`,
    detalle: { tipo: "meta", empresa_id, kpi_codigo, periodo },
  });
  revalidatePath("/admin/metas");
  revalidatePath("/gestion");
  revalidatePath("/informes");
  return exito("Meta guardada.");
}

export async function quitarMeta(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);
  const campos = esquemaQuitarMeta.safeParse({ empresa_id: formData.get("empresa_id"), kpi_codigo: formData.get("kpi_codigo"), periodo: formData.get("periodo") });
  if (!campos.success) return falla(primerError(campos.error));
  const { empresa_id, kpi_codigo, periodo } = campos.data;

  const admin = crearClienteAdmin();
  const { error } = await admin.from("metas").delete().eq("empresa_id", empresa_id).eq("kpi_codigo", kpi_codigo).eq("periodo", periodo);
  if (error) return falla("No se pudo quitar la meta. Intenta de nuevo.");
  await registrarAuditoria({
    usuarioId: auth.usuarioId,
    accion: "cambio_configuracion",
    entidad: "metas",
    entidadId: `${empresa_id}:${kpi_codigo}:${periodo}`,
    detalle: { tipo: "meta_eliminada", empresa_id, kpi_codigo, periodo },
  });
  revalidatePath("/admin/metas");
  revalidatePath("/gestion");
  revalidatePath("/informes");
  return exito("Meta quitada: el indicador queda «Sin meta definida».");
}

// ---------------------------------------------------------------------------
// Usuarios y asignación a empresas
// ---------------------------------------------------------------------------

function leerEmpresas(formData: FormData): string[] {
  return formData.getAll("empresas").map(String).filter(Boolean);
}

export async function crearUsuario(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);
  const campos = esquemaUsuarioNuevo.safeParse({
    email: formData.get("email"),
    nombre: formData.get("nombre"),
    rol: formData.get("rol"),
    telefono_whatsapp: formData.get("telefono_whatsapp") ?? "",
    empresas: leerEmpresas(formData),
  });
  if (!campos.success) return falla(primerError(campos.error));
  const { email, nombre, rol, telefono_whatsapp, empresas } = campos.data;
  if (necesitaEmpresas(rol) && empresas.length === 0) return falla("Un gerente o contador necesita al menos una empresa asignada.");

  const admin = crearClienteAdmin();
  const contrasena = generarContrasena();
  const { data: creado, error: errorAuth } = await admin.auth.admin.createUser({ email, password: contrasena, email_confirm: true });
  if (errorAuth || !creado.user) {
    log.error("admin.usuario", { paso: "admin.usuario.auth", codigo: errorAuth?.status ?? null, mensaje: errorAuth?.message ?? null });
    return falla(errorAuth?.message?.includes("already") ? "Ya existe un usuario con ese correo." : "No se pudo crear la cuenta. Intenta de nuevo.");
  }
  const id = creado.user.id;
  const { error: errorPerfil } = await admin.from("perfiles").insert({ id, nombre, email, rol, telefono_whatsapp: telefono_whatsapp || null, activo: true });
  if (errorPerfil) {
    log.error("admin.usuario", { paso: "admin.usuario.perfil", codigo: errorPerfil.code });
    await admin.auth.admin.deleteUser(id);
    return falla("No se pudo crear el perfil. Intenta de nuevo.");
  }
  if (empresas.length > 0) {
    const { error: errorAsig } = await admin.from("usuario_empresa").insert(empresas.map((empresa_id) => ({ usuario_id: id, empresa_id })));
    if (errorAsig) log.error("admin.usuario", { paso: "admin.usuario.empresas", codigo: errorAsig.code });
  }
  await registrarAuditoria({ usuarioId: auth.usuarioId, accion: "cambio_configuracion", entidad: "perfiles", entidadId: id, detalle: { tipo: "usuario_creado", rol, empresas: empresas.length } });
  revalidatePath("/admin/usuarios");
  return exito(`Usuario creado. Entrega la contraseña inicial por un canal seguro; no se vuelve a mostrar.`, contrasena);
}

export async function actualizarUsuario(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);
  const campos = esquemaUsuarioEditar.safeParse({
    id: formData.get("id"),
    nombre: formData.get("nombre"),
    rol: formData.get("rol"),
    telefono_whatsapp: formData.get("telefono_whatsapp") ?? "",
    activo: formData.get("activo") === "on",
    empresas: leerEmpresas(formData),
  });
  if (!campos.success) return falla(primerError(campos.error));
  const { id, nombre, rol, telefono_whatsapp, activo, empresas } = campos.data;
  if (id === auth.usuarioId && (!activo || rol !== "admin")) return falla("No puedes desactivarte ni quitarte el rol de administrador a ti mismo.");
  if (activo && necesitaEmpresas(rol) && empresas.length === 0) return falla("Un gerente o contador necesita al menos una empresa asignada.");

  const admin = crearClienteAdmin();
  const { error } = await admin.from("perfiles").update({ nombre, rol, telefono_whatsapp: telefono_whatsapp || null, activo }).eq("id", id);
  if (error) {
    log.error("admin.usuario", { paso: "admin.usuario.actualizar", codigo: error.code });
    return falla("No se pudo actualizar el usuario. Intenta de nuevo.");
  }
  // Reemplaza las asignaciones (sin historial: es configuración).
  await admin.from("usuario_empresa").delete().eq("usuario_id", id);
  if (empresas.length > 0) {
    const { error: errorAsig } = await admin.from("usuario_empresa").insert(empresas.map((empresa_id) => ({ usuario_id: id, empresa_id })));
    if (errorAsig) return falla("Se actualizó el perfil pero no las empresas asignadas. Revisa e intenta de nuevo.");
  }
  await registrarAuditoria({ usuarioId: auth.usuarioId, accion: "cambio_configuracion", entidad: "perfiles", entidadId: id, detalle: { tipo: "usuario_actualizado", rol, activo, empresas: empresas.length } });
  revalidatePath("/admin/usuarios");
  return exito("Usuario actualizado.");
}

export async function restablecerContrasena(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return falla("Usuario inválido.");

  const admin = crearClienteAdmin();
  const contrasena = generarContrasena();
  const { error } = await admin.auth.admin.updateUserById(id, { password: contrasena });
  if (error) {
    log.error("admin.usuario", { paso: "admin.usuario.contrasena", codigo: error.status ?? null });
    return falla("No se pudo generar la contraseña. Intenta de nuevo.");
  }
  await registrarAuditoria({ usuarioId: auth.usuarioId, accion: "cambio_configuracion", entidad: "perfiles", entidadId: id, detalle: { tipo: "contrasena_restablecida" } });
  return exito("Contraseña nueva generada. Entrégala por un canal seguro; no se vuelve a mostrar.", contrasena);
}

// ---------------------------------------------------------------------------
// Definiciones de KPI (texto, sentido y umbrales; las fórmulas viven en lib/kpi/calcular.ts)
// ---------------------------------------------------------------------------

export async function guardarKpi(_anterior: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const auth = await autorizarAdmin();
  if (!auth.ok) return falla(auth.error);
  const campos = esquemaKpi.safeParse({
    codigo: formData.get("codigo"),
    nombre: formData.get("nombre"),
    definicion: formData.get("definicion"),
    formula_texto: formData.get("formula_texto"),
    sentido: formData.get("sentido"),
    umbral_alerta: formData.get("umbral_alerta") ?? "",
    umbral_ok: formData.get("umbral_ok") ?? "",
    activo: formData.get("activo") === "on",
  });
  if (!campos.success) return falla(primerError(campos.error));
  const d = campos.data;
  const umbralAlerta = d.umbral_alerta ? leerNumero(d.umbral_alerta) : null;
  const umbralOk = d.umbral_ok ? leerNumero(d.umbral_ok) : null;
  if ((d.umbral_alerta && umbralAlerta === null) || (d.umbral_ok && umbralOk === null)) return falla("Los umbrales deben ser números (o quedar vacíos).");

  const admin = crearClienteAdmin();
  const { error } = await admin
    .from("kpi_definiciones")
    .update({ nombre: d.nombre, definicion: d.definicion, formula_texto: d.formula_texto, sentido: d.sentido, umbral_alerta: umbralAlerta, umbral_ok: umbralOk, activo: d.activo })
    .eq("codigo", d.codigo);
  if (error) {
    log.error("admin.kpi", { paso: "admin.kpi.guardar", codigo: error.code });
    return falla("No se pudo guardar la definición. Intenta de nuevo.");
  }
  await registrarAuditoria({ usuarioId: auth.usuarioId, accion: "cambio_configuracion", entidad: "kpi_definiciones", entidadId: d.codigo, detalle: { tipo: "kpi_actualizado", sentido: d.sentido, activo: d.activo } });
  revalidatePath("/admin/kpi");
  revalidatePath("/gestion");
  return exito("Definición guardada.");
}

export { inicial as estadoInicialAccion };
