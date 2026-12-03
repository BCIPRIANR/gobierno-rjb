/**
 * Prueba de integración contra la base real: las funciones SQL `registrar_carga` y
 * `aceptar_carga` y la subida directa a Storage con URL firmada.
 * Usa la Empresa Demo con un tipo/periodo que no tiene cargas (PAGOS_PROVEEDOR, 2020-01)
 * y limpia todo al final. Se omite si falta .env.local con la llave service_role.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import type { Database, Json } from "@/lib/supabase/tipos";

const RAIZ = join(__dirname, "..", "..");
const RUTA_ENV = join(RAIZ, ".env.local");

function leerPares(ruta: string): Record<string, string> {
  return Object.fromEntries(
    readFileSync(ruta, "utf8")
      .split(/\r?\n/)
      .filter((l) => l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }),
  );
}

const env = existsSync(RUTA_ENV) ? leerPares(RUTA_ENV) : {};
const activa = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY);

const TIPO = "PAGOS_PROVEEDOR";
const PERIODO = "2020-01-01";
const NIT_PRUEBA = "999000111";
const PREFIJO_RUTA = "pruebas-integracion";

describe.skipIf(!activa)("cargas transaccionales (registrar_carga / aceptar_carga / Storage)", () => {
  const admin = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const anonimo = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });

  const cargasCreadas: string[] = [];
  const objetosCreados: string[] = [];

  async function contexto() {
    const { data: empresa } = await admin.from("empresas").select("id").eq("slug", "empresa-demo").single();
    const { data: perfil } = await admin.from("perfiles").select("id").eq("activo", true).limit(1).single();
    if (!empresa || !perfil) throw new Error("Faltan la Empresa Demo o un perfil activo.");
    return { empresaId: empresa.id, usuarioId: perfil.id };
  }

  async function registrar(id: string) {
    const { empresaId, usuarioId } = await contexto();
    const { data, error } = await admin.rpc("registrar_carga", {
      p_id: id,
      p_empresa: empresaId,
      p_tipo: TIPO,
      p_periodo: PERIODO,
      p_caracter: "preliminar",
      p_nombre: "prueba.xlsx",
      p_ruta: `${PREFIJO_RUTA}/${id}.xlsx`,
      p_hash: "0".repeat(64),
      p_usuario: usuarioId,
    });
    if (error) throw error;
    cargasCreadas.push(id);
    return data as number;
  }

  const filaBuena = (concepto: string, valor: number) => ({
    periodo: PERIODO,
    seccion: "pagos",
    concepto,
    nit: NIT_PRUEBA,
    razon_social: concepto,
    valor,
    unidad: "COP",
    hoja_origen: "Hoja1",
    fila_origen: 2,
    columna_origen: "C",
  });

  afterAll(async () => {
    if (cargasCreadas.length) await admin.from("cargas").delete().in("id", cargasCreadas);
    await admin.from("terceros").delete().eq("nit", NIT_PRUEBA);
    if (objetosCreados.length) await admin.storage.from("cargas").remove(objetosCreados);
  });

  it("registrar_carga asigna versiones consecutivas dentro de la base", async () => {
    const v1 = await registrar(crypto.randomUUID());
    const v2 = await registrar(crypto.randomUUID());
    expect(v2).toBe(v1 + 1);
  });

  it("aceptar_carga no deja nada a medias cuando una fila es inválida", async () => {
    const id = crypto.randomUUID();
    await registrar(id);
    const hechos = [filaBuena("Proveedor prueba", 1000), { ...filaBuena("Proveedor prueba", 2000), seccion: "seccion_inexistente" }];

    const { error } = await admin.rpc("aceptar_carga", { p_carga: id, p_hechos: hechos as Json, p_checks: [] as Json, p_tipo_tercero: "proveedor" });
    expect(error).not.toBeNull();

    const { data: carga } = await admin.from("cargas").select("estado, vigente").eq("id", id).single();
    expect(carga?.estado).toBe("procesando");
    const { count } = await admin.from("hechos_financieros").select("id", { count: "exact", head: true }).eq("carga_id", id);
    expect(count).toBe(0);
    // El tercero se insertó dentro de la misma transacción: también se revirtió.
    const { data: tercero } = await admin.from("terceros").select("id").eq("nit", NIT_PRUEBA).maybeSingle();
    expect(tercero).toBeNull();
  });

  it("aceptar_carga inserta hechos, crea el tercero y retira la vigencia de la versión anterior", async () => {
    const primera = crypto.randomUUID();
    const segunda = crypto.randomUUID();
    await registrar(primera);
    await registrar(segunda);
    const checks = [{ codigo: "prueba", ok: true, nivel: "aviso", mensaje: "Aviso de prueba" }];

    const r1 = await admin.rpc("aceptar_carga", { p_carga: primera, p_hechos: [filaBuena("Proveedor prueba", 1000)] as Json, p_checks: checks as Json, p_tipo_tercero: "proveedor" });
    expect(r1.error).toBeNull();
    expect(r1.data).toBe(1);

    const r2 = await admin.rpc("aceptar_carga", {
      p_carga: segunda,
      p_hechos: [filaBuena("Proveedor prueba", 1500), filaBuena("Otro concepto", 500)] as Json,
      p_checks: [] as Json,
      p_tipo_tercero: "proveedor",
    });
    expect(r2.error).toBeNull();
    expect(r2.data).toBe(2);

    const { data: cargas } = await admin.from("cargas").select("id, estado, vigente, resultado_checks").in("id", [primera, segunda]);
    const c1 = cargas?.find((c) => c.id === primera);
    const c2 = cargas?.find((c) => c.id === segunda);
    expect(c1).toMatchObject({ estado: "aceptada", vigente: false });
    expect(c2).toMatchObject({ estado: "aceptada", vigente: true });
    expect(c1?.resultado_checks).toEqual(checks);

    const { data: hechos } = await admin.from("hechos_financieros").select("valor, terceros(nit, tipo)").eq("carga_id", segunda).order("valor");
    expect(hechos?.map((h) => Number(h.valor))).toEqual([500, 1500]);
    expect(hechos?.[0]?.terceros).toMatchObject({ nit: NIT_PRUEBA, tipo: "proveedor" });

    // Reproceso idempotente: aceptar de nuevo reemplaza los hechos sin duplicarlos.
    const r3 = await admin.rpc("aceptar_carga", { p_carga: segunda, p_hechos: [filaBuena("Proveedor prueba", 1500)] as Json, p_checks: [] as Json, p_tipo_tercero: "proveedor" });
    expect(r3.data).toBe(1);
    const { count } = await admin.from("hechos_financieros").select("id", { count: "exact", head: true }).eq("carga_id", segunda);
    expect(count).toBe(1);
  });

  it("el navegador sube directo a Storage con URL firmada y el bucket exige .xlsx", async () => {
    const ruta = `${PREFIJO_RUTA}/${crypto.randomUUID()}.xlsx`;
    const { data: firma, error: errorFirma } = await admin.storage.from("cargas").createSignedUploadUrl(ruta);
    expect(errorFirma).toBeNull();
    if (!firma) return;
    objetosCreados.push(ruta);

    const contenido = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
    const subida = await anonimo.storage
      .from("cargas")
      .uploadToSignedUrl(firma.path, firma.token, contenido, { contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    expect(subida.error).toBeNull();

    const { data: descargado } = await admin.storage.from("cargas").download(ruta);
    expect(new Uint8Array(await descargado!.arrayBuffer())).toEqual(contenido);

    // Otro tipo MIME no entra al bucket.
    const rutaMala = `${PREFIJO_RUTA}/${crypto.randomUUID()}.html`;
    const { data: firmaMala } = await admin.storage.from("cargas").createSignedUploadUrl(rutaMala);
    objetosCreados.push(rutaMala);
    const mala = await anonimo.storage.from("cargas").uploadToSignedUrl(firmaMala!.path, firmaMala!.token, new TextEncoder().encode("<html>"), { contentType: "text/html" });
    expect(mala.error).not.toBeNull();
  });
});
