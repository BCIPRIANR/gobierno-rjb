import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/tipos";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { registrarAuditoria } from "@/lib/auditoria";
import { log, mensajeDe } from "@/lib/log";
import { responderChat } from "@/lib/ia/chat";
import { enviarWhatsApp } from "@/lib/notificaciones/whatsapp";
import { conversacionDesdeTelefono, extraerMensajes, responderVerificacion, verificarFirma, type MensajeEntrante } from "@/lib/notificaciones/whatsapp-entrante";

/**
 * Webhook de WhatsApp Cloud API: mensajes entrantes del Founder (y gerentes/admin).
 * - GET: verificación de Meta con `hub.verify_token` = WHATSAPP_VERIFY_TOKEN.
 * - POST: firma `X-Hub-Signature-256` con WHATSAPP_APP_SECRET; se responde 200 de
 *   inmediato y la respuesta del chat se genera después (`after`).
 * Solo responde a teléfonos registrados en `perfiles.telefono_whatsapp` con rol con
 * acceso al chat. Las herramientas leen con una sesión del propio usuario (RLS).
 */

const ROLES_CHAT = new Set(["founder", "admin", "gerente"]);
/** Mensajes más viejos que esto (reintentos tardíos de Meta) se ignoran. */
const MAX_ANTIGUEDAD_S = 10 * 60;

export async function GET(request: NextRequest) {
  const r = responderVerificacion(request.nextUrl.searchParams, process.env.WHATSAPP_VERIFY_TOKEN);
  return new NextResponse(r.cuerpo, { status: r.status, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: NextRequest) {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) {
    return NextResponse.json({ error: "WHATSAPP_APP_SECRET no está configurado." }, { status: 503 });
  }
  const cuerpo = await request.text();
  if (!verificarFirma(cuerpo, request.headers.get("x-hub-signature-256"), secreto)) {
    log.aviso("whatsapp.firma_invalida", { paso: "whatsapp.webhook" });
    return NextResponse.json({ error: "Firma inválida." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(cuerpo);
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400 });
  }
  const mensajes = extraerMensajes(payload);
  if (mensajes.length > 0) {
    after(async () => {
      for (const m of mensajes) await atenderMensaje(m);
    });
  }
  // Meta reintenta si no recibe 200 rápido.
  return NextResponse.json({ recibidos: mensajes.length });
}

async function atenderMensaje(m: MensajeEntrante) {
  const admin = crearClienteAdmin();
  try {
    if (m.timestamp && Date.now() / 1000 - m.timestamp > MAX_ANTIGUEDAD_S) return;

    // Idempotencia: Meta puede reenviar el mismo mensaje.
    const { data: repetido } = await admin.from("chat_mensajes").select("id").contains("metadatos", { wa_id: m.id }).limit(1).maybeSingle();
    if (repetido) return;

    const { data: perfil } = await admin
      .from("perfiles")
      .select("id, nombre, email, rol, activo")
      .eq("telefono_whatsapp", m.de)
      .eq("activo", true)
      .maybeSingle();
    if (!perfil || !ROLES_CHAT.has(perfil.rol)) {
      // Número desconocido: no se responde (no revelar que el servicio existe).
      log.aviso("whatsapp.numero_no_autorizado", { paso: "whatsapp.webhook", mensaje: m.id });
      return;
    }

    const sesion = await sesionDelUsuario(admin, perfil.email);
    if (!sesion) {
      await enviarWhatsApp(m.de, "No pude abrir tu sesión para consultar los datos. Intenta de nuevo en un momento.");
      return;
    }

    const conversacionId = conversacionDesdeTelefono(m.de);
    const resultado = await responderChat({
      usuario: { id: perfil.id, nombre: perfil.nombre, email: perfil.email, rol: perfil.rol },
      supabase: sesion,
      conversacionId,
      pregunta: m.texto.slice(0, 1000),
      canal: "whatsapp",
      metadatosUsuario: { wa_id: m.id },
    });
    await sesion.auth.signOut().catch(() => undefined);

    await registrarAuditoria({
      usuarioId: perfil.id,
      accion: "consulta_chat",
      entidad: "chat_mensajes",
      entidadId: conversacionId,
      detalle: resultado.ok ? { canal: "whatsapp", herramientas: resultado.herramientas, modelo: resultado.modelo } : { canal: "whatsapp", error: resultado.codigo },
    });

    const envio = await enviarWhatsApp(m.de, resultado.ok ? resultado.respuesta : resultado.error);
    if (!envio.ok) log.error("whatsapp.respuesta", { paso: "whatsapp.responder", mensaje: envio.error });
  } catch (e) {
    log.error("whatsapp.atender", { paso: "whatsapp.webhook", mensaje: mensajeDe(e) });
  }
}

/**
 * Sesión de Supabase del usuario dueño del teléfono, para que las herramientas lean
 * bajo su RLS: se genera un enlace mágico con service_role y se canjea al instante.
 * Nunca se envía por correo ni se expone el enlace.
 */
async function sesionDelUsuario(admin: ReturnType<typeof crearClienteAdmin>, email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) {
    log.error("whatsapp.sesion", { paso: "whatsapp.sesion", mensaje: error?.message ?? "sin token" });
    return null;
  }
  const cliente = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const canje = await cliente.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (canje.error || !canje.data.session) {
    log.error("whatsapp.sesion", { paso: "whatsapp.canje", mensaje: canje.error?.message ?? "sin sesión" });
    return null;
  }
  return cliente;
}
