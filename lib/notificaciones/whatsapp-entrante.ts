import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Lectura de los webhooks de WhatsApp Cloud API (Meta). Funciones puras, con pruebas.
 * Meta firma cada POST con HMAC-SHA256 del cuerpo crudo usando el App Secret.
 */

export type MensajeEntrante = {
  /** Id del mensaje en Meta (wamid…): sirve para no procesarlo dos veces. */
  id: string;
  /** Teléfono E.164 sin '+'. */
  de: string;
  texto: string;
  /** Epoch en segundos, como lo manda Meta. */
  timestamp: number;
};

/** Compara `X-Hub-Signature-256` ("sha256=<hex>") con el HMAC del cuerpo crudo. */
export function verificarFirma(cuerpo: string, encabezado: string | null, appSecret: string): boolean {
  if (!encabezado || !encabezado.startsWith("sha256=")) return false;
  const esperado = createHmac("sha256", appSecret).update(cuerpo, "utf8").digest("hex");
  const recibido = encabezado.slice("sha256=".length);
  if (recibido.length !== esperado.length) return false;
  return timingSafeEqual(Buffer.from(recibido, "hex"), Buffer.from(esperado, "hex"));
}

/** Extrae los mensajes de texto del payload de Meta; ignora estados de entrega, medios, etc. */
export function extraerMensajes(payload: unknown): MensajeEntrante[] {
  const salida: MensajeEntrante[] = [];
  if (!payload || typeof payload !== "object") return salida;
  const p = payload as { object?: unknown; entry?: unknown };
  if (p.object !== "whatsapp_business_account" || !Array.isArray(p.entry)) return salida;

  for (const entrada of p.entry) {
    const cambios = (entrada as { changes?: unknown }).changes;
    if (!Array.isArray(cambios)) continue;
    for (const cambio of cambios) {
      const valor = (cambio as { field?: unknown; value?: unknown }).value;
      const mensajes = valor && typeof valor === "object" ? (valor as { messages?: unknown }).messages : undefined;
      if (!Array.isArray(mensajes)) continue;
      for (const m of mensajes) {
        const msg = m as { id?: unknown; from?: unknown; type?: unknown; timestamp?: unknown; text?: { body?: unknown } };
        if (msg.type !== "text" || typeof msg.id !== "string" || typeof msg.from !== "string") continue;
        const texto = typeof msg.text?.body === "string" ? msg.text.body.trim() : "";
        if (!texto) continue;
        const ts = Number(msg.timestamp);
        salida.push({ id: msg.id, de: msg.from.replace(/\D/g, ""), texto, timestamp: Number.isFinite(ts) ? ts : 0 });
      }
    }
  }
  return salida;
}

/**
 * Conversación estable por teléfono (uuid v5-like derivado con SHA-256): todos los
 * mensajes de un mismo número comparten historial, como una conversación web.
 */
export function conversacionDesdeTelefono(telefono: string): string {
  const hex = createHmac("sha256", "whatsapp-conversacion").update(telefono).digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Respuesta al GET de verificación de Meta: devuelve el challenge si el token coincide. */
export function responderVerificacion(params: URLSearchParams, tokenEsperado: string | undefined): { status: number; cuerpo: string } {
  const modo = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const reto = params.get("hub.challenge");
  if (!tokenEsperado) return { status: 503, cuerpo: "WHATSAPP_VERIFY_TOKEN no está configurado." };
  if (modo === "subscribe" && token === tokenEsperado && reto) return { status: 200, cuerpo: reto };
  return { status: 403, cuerpo: "Token de verificación inválido." };
}
