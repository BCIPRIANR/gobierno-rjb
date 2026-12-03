import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { conversacionDesdeTelefono, extraerMensajes, responderVerificacion, verificarFirma } from "@/lib/notificaciones/whatsapp-entrante";

const SECRETO = "secreto-de-prueba";

function firmar(cuerpo: string, secreto = SECRETO): string {
  return `sha256=${createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex")}`;
}

const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            messages: [
              { id: "wamid.1", from: "+57 300 123 4567", type: "text", timestamp: "1764770000", text: { body: "  ¿Cómo cerró Multisalud?  " } },
              { id: "wamid.2", from: "573001234567", type: "image", timestamp: "1764770001" },
              { id: "wamid.3", from: "573001234567", type: "text", timestamp: "1764770002", text: { body: "   " } },
            ],
          },
        },
        { field: "messages", value: { statuses: [{ id: "wamid.1", status: "delivered" }] } },
      ],
    },
  ],
};

describe("verificarFirma", () => {
  it("acepta la firma HMAC-SHA256 del cuerpo crudo y rechaza las demás", () => {
    const cuerpo = JSON.stringify(payload);
    expect(verificarFirma(cuerpo, firmar(cuerpo), SECRETO)).toBe(true);
    expect(verificarFirma(cuerpo, firmar(cuerpo, "otro"), SECRETO)).toBe(false);
    expect(verificarFirma(cuerpo + " ", firmar(cuerpo), SECRETO)).toBe(false);
    expect(verificarFirma(cuerpo, null, SECRETO)).toBe(false);
    expect(verificarFirma(cuerpo, "md5=abc", SECRETO)).toBe(false);
    expect(verificarFirma(cuerpo, "sha256=zz", SECRETO)).toBe(false);
  });
});

describe("extraerMensajes", () => {
  it("toma solo mensajes de texto no vacíos y normaliza el teléfono", () => {
    const m = extraerMensajes(payload);
    expect(m).toEqual([{ id: "wamid.1", de: "573001234567", texto: "¿Cómo cerró Multisalud?", timestamp: 1764770000 }]);
  });

  it("ignora payloads de otro objeto o mal formados", () => {
    expect(extraerMensajes({ object: "page", entry: [] })).toEqual([]);
    expect(extraerMensajes(null)).toEqual([]);
    expect(extraerMensajes({ object: "whatsapp_business_account", entry: [{ changes: [{ value: {} }] }] })).toEqual([]);
  });
});

describe("conversacionDesdeTelefono", () => {
  it("es estable por número y tiene forma de uuid", () => {
    const a = conversacionDesdeTelefono("573001234567");
    expect(a).toBe(conversacionDesdeTelefono("573001234567"));
    expect(a).not.toBe(conversacionDesdeTelefono("573001234568"));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("responderVerificacion", () => {
  it("devuelve el challenge solo con el token correcto", () => {
    const ok = responderVerificacion(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "t", "hub.challenge": "123" }), "t");
    expect(ok).toEqual({ status: 200, cuerpo: "123" });
    expect(responderVerificacion(new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": "x", "hub.challenge": "123" }), "t").status).toBe(403);
    expect(responderVerificacion(new URLSearchParams(), undefined).status).toBe(503);
  });
});
