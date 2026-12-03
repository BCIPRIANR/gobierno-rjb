/**
 * Prueba de integración contra la base real: carpetas de análisis del chat.
 * - RLS: el gerente demo solo ve sus carpetas y archivos, no los de otro usuario.
 * - Trigger: la cuarta carpeta activa se rechaza; eliminar una libera el cupo.
 * - Bucket `analisis`: subida con URL firmada, descarga por el servidor y lectura
 *   con las herramientas del chat bajo la sesión del gerente.
 * Se omite si faltan .env.local (service_role) o tests/fixtures/usuario-demo.txt.
 * Todo lo creado se borra al final (borrado físico con service_role).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";
import type { Database, Json } from "@/lib/supabase/tipos";
import { calcularSha256 } from "@/lib/cargas/hash";
import { indexarLibro } from "@/lib/chat/indice";
import { BUCKET_ANALISIS, ETIQUETA_ANALISIS, MIME_XLSX, rutaStorageAnalisis } from "@/lib/chat/validacion";
import { ejecutarHerramientaAnalisis } from "@/lib/ia/herramientas-analisis";

const RAIZ = join(__dirname, "..", "..");
const RUTA_ENV = join(RAIZ, ".env.local");
const RUTA_USUARIOS = join(RAIZ, "tests", "fixtures", "usuario-demo.txt");
const FIXTURE = join(RAIZ, "tests", "fixtures", "anonimizados", "proveedores.xlsx");

function leerPares(texto: string): Record<string, string> {
  return Object.fromEntries(
    texto
      .split(/\r?\n/)
      .filter((l) => l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      }),
  );
}

function credencialesGerente(): { email: string; password: string } | null {
  if (!existsSync(RUTA_USUARIOS)) return null;
  const bloque = readFileSync(RUTA_USUARIOS, "utf8").split("--- gerente demo ---")[1];
  if (!bloque) return null;
  const pares = leerPares(bloque);
  return pares.email && pares.password ? { email: pares.email, password: pares.password } : null;
}

const env = existsSync(RUTA_ENV) ? leerPares(readFileSync(RUTA_ENV, "utf8")) : {};
const gerente = credencialesGerente();
const activa = Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY && gerente);
// Las herramientas del chat leen Storage con crearClienteAdmin(), que toma las claves del entorno.
if (activa) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
}

const PREFIJO = "prueba-integracion-";

describe.skipIf(!activa)("carpetas de análisis (RLS, límite de 3 y bucket)", () => {
  const admin = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const carpetasCreadas: string[] = [];
  const objetosCreados: string[] = [];

  let sesion: { supabase: SupabaseClient<Database>; usuarioId: string } | null = null;
  async function comoGerente() {
    if (sesion) return sesion;
    const supabase = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data, error } = await supabase.auth.signInWithPassword(gerente as { email: string; password: string });
    if (error || !data.user) throw new Error(`No se pudo iniciar sesión: ${error?.message}`);
    sesion = { supabase, usuarioId: data.user.id };
    return sesion;
  }

  async function otroUsuario(): Promise<string> {
    const { usuarioId } = await comoGerente();
    const { data } = await admin.from("perfiles").select("id").neq("id", usuarioId).limit(1).single();
    if (!data) throw new Error("Hace falta otro perfil en la base.");
    return data.id;
  }

  async function crearCarpeta(usuarioId: string, nombre: string) {
    const { data, error } = await admin.from("carpetas_analisis").insert({ usuario_id: usuarioId, nombre: PREFIJO + nombre }).select("id").single();
    if (error || !data) throw error ?? new Error("sin carpeta");
    carpetasCreadas.push(data.id);
    return data.id;
  }

  /** Las carpetas activas de prueba que ya existían (p. ej. por una corrida anterior) se eliminan antes de empezar. */
  async function limpiarPrevias(usuarioId: string) {
    const { data } = await admin.from("carpetas_analisis").select("id").eq("usuario_id", usuarioId).like("nombre", `${PREFIJO}%`);
    if (data && data.length > 0) await admin.from("carpetas_analisis").delete().in("id", data.map((c) => c.id));
  }

  afterAll(async () => {
    if (objetosCreados.length > 0) await admin.storage.from(BUCKET_ANALISIS).remove(objetosCreados);
    if (carpetasCreadas.length > 0) await admin.from("carpetas_analisis").delete().in("id", carpetasCreadas);
  });

  it("RLS: el gerente ve solo sus carpetas, no las de otro usuario (ni con service_role por medio)", async () => {
    const { supabase, usuarioId } = await comoGerente();
    await limpiarPrevias(usuarioId);
    const ajeno = await otroUsuario();
    await limpiarPrevias(ajeno);
    const propia = await crearCarpeta(usuarioId, "propia");
    const ajena = await crearCarpeta(ajeno, "ajena");

    const { data: visibles } = await supabase.from("carpetas_analisis").select("id").is("eliminada_en", null);
    const ids = (visibles ?? []).map((c) => c.id);
    expect(ids).toContain(propia);
    expect(ids).not.toContain(ajena);

    // Tampoco por id directo ni por sus archivos.
    const { data: directa } = await supabase.from("carpetas_analisis").select("id").eq("id", ajena).maybeSingle();
    expect(directa).toBeNull();
    const { data: archivosAjenos } = await supabase.from("archivos_analisis").select("id").eq("carpeta_id", ajena);
    expect(archivosAjenos).toEqual([]);

    // Sin políticas de escritura: el usuario no puede insertar por su cuenta.
    const { error } = await supabase.from("carpetas_analisis").insert({ usuario_id: usuarioId, nombre: PREFIJO + "directa" });
    expect(error).not.toBeNull();
  });

  it("trigger: la cuarta carpeta activa se rechaza y eliminar una libera el cupo", async () => {
    const { usuarioId } = await comoGerente();
    const { count } = await admin.from("carpetas_analisis").select("id", { count: "exact", head: true }).eq("usuario_id", usuarioId).is("eliminada_en", null);
    // Completa hasta 3 (la prueba anterior ya creó una).
    for (let i = count ?? 0; i < 3; i += 1) await crearCarpeta(usuarioId, `cupo-${i}`);

    const cuarta = await admin.from("carpetas_analisis").insert({ usuario_id: usuarioId, nombre: PREFIJO + "cuarta" }).select("id").single();
    expect(cuarta.error?.code).toBe("23514");

    const { data: primera } = await admin.from("carpetas_analisis").select("id").eq("usuario_id", usuarioId).is("eliminada_en", null).order("creada_en").limit(1).single();
    const { error: errorEliminar } = await admin.from("carpetas_analisis").update({ eliminada_en: new Date().toISOString() }).eq("id", primera!.id);
    expect(errorEliminar).toBeNull();

    // Nombre repetido entre activas (sin distinguir mayúsculas): unicidad, con cupo disponible.
    const { data: activa } = await admin.from("carpetas_analisis").select("nombre").eq("usuario_id", usuarioId).is("eliminada_en", null).limit(1).single();
    const repetida = await admin.from("carpetas_analisis").insert({ usuario_id: usuarioId, nombre: activa!.nombre.toUpperCase() }).select("id").single();
    expect(repetida.error?.code).toBe("23505");

    const quinta = await admin.from("carpetas_analisis").insert({ usuario_id: usuarioId, nombre: PREFIJO + "tras-eliminar" }).select("id").single();
    expect(quinta.error).toBeNull();
    if (quinta.data) carpetasCreadas.push(quinta.data.id);
  });

  it("bucket: subida con URL firmada, registro con índice y lectura con las herramientas bajo RLS", async () => {
    const { supabase, usuarioId } = await comoGerente();
    const { data: carpeta } = await admin.from("carpetas_analisis").select("id, nombre").eq("usuario_id", usuarioId).is("eliminada_en", null).order("creada_en").limit(1).single();
    expect(carpeta).not.toBeNull();
    const archivoId = randomUUID();
    const ruta = rutaStorageAnalisis(usuarioId, carpeta!.id, archivoId);
    const contenido = new Uint8Array(readFileSync(FIXTURE));

    // Paso 1: el servidor firma. Paso 2: el navegador (aquí, el cliente del usuario) sube con el token.
    const { data: firma, error: errorFirma } = await admin.storage.from(BUCKET_ANALISIS).createSignedUploadUrl(ruta);
    expect(errorFirma).toBeNull();
    const { error: errorSubida } = await supabase.storage.from(BUCKET_ANALISIS).uploadToSignedUrl(ruta, firma!.token, contenido, { contentType: MIME_XLSX });
    expect(errorSubida).toBeNull();
    objetosCreados.push(ruta);

    // El bucket rechaza otros tipos de contenido.
    const rutaMala = rutaStorageAnalisis(usuarioId, carpeta!.id, randomUUID());
    const { data: firmaMala } = await admin.storage.from(BUCKET_ANALISIS).createSignedUploadUrl(rutaMala);
    const { error: errorTipo } = await supabase.storage.from(BUCKET_ANALISIS).uploadToSignedUrl(rutaMala, firmaMala!.token, new TextEncoder().encode("hola"), { contentType: "text/plain" });
    expect(errorTipo).not.toBeNull();
    objetosCreados.push(rutaMala);

    // Paso 3: el servidor descarga, indexa y registra.
    const { data: descarga } = await admin.storage.from(BUCKET_ANALISIS).download(ruta);
    const bajado = new Uint8Array(await descarga!.arrayBuffer());
    expect(calcularSha256(bajado)).toBe(calcularSha256(contenido));
    const resumen = indexarLibro(bajado);
    const { error: errorRegistro } = await admin.from("archivos_analisis").insert({
      id: archivoId,
      carpeta_id: carpeta!.id,
      nombre_archivo: "proveedores.xlsx",
      ruta_storage: ruta,
      hash_sha256: calcularSha256(bajado),
      tamano: bajado.byteLength,
      resumen: resumen as unknown as NonNullable<Json>,
    });
    expect(errorRegistro).toBeNull();

    // El usuario puede leer su objeto desde Storage, pero no uno de otra carpeta raíz.
    const { error: errorLectura } = await supabase.storage.from(BUCKET_ANALISIS).download(ruta);
    expect(errorLectura).toBeNull();
    const { data: ajeno } = await supabase.storage.from(BUCKET_ANALISIS).list(randomUUID());
    expect(ajeno ?? []).toEqual([]);

    // Herramientas del chat con la sesión del gerente.
    const ctx = { supabase, usuarioId };
    const lista = await ejecutarHerramientaAnalisis(ctx, "listar_archivos_analisis", {});
    expect(lista.etiqueta).toBe(ETIQUETA_ANALISIS);
    const carpetas = lista.carpetas as { carpeta: string; archivos: { archivo_id: string; hojas: { nombre: string; filas: number }[] }[] }[];
    const encontrada = carpetas.find((c) => c.carpeta === carpeta!.nombre);
    expect(encontrada?.archivos.map((a) => a.archivo_id)).toContain(archivoId);
    const hoja = encontrada!.archivos.find((a) => a.archivo_id === archivoId)!.hojas[0];
    expect(hoja.filas).toBeGreaterThan(0);

    const lectura = await ejecutarHerramientaAnalisis(ctx, "leer_archivo_analisis", { archivo_id: archivoId, hoja: hoja.nombre, fila_desde: 1, fila_hasta: 500 });
    expect(lectura.etiqueta).toBe(ETIQUETA_ANALISIS);
    expect((lectura.filas as unknown[]).length).toBe(Math.min(200, hoja.filas));

    // Un archivo que no es suyo no existe para la herramienta.
    const otro = await ejecutarHerramientaAnalisis(ctx, "leer_archivo_analisis", { archivo_id: randomUUID(), hoja: hoja.nombre, fila_desde: 1, fila_hasta: 10 });
    expect(String(otro.error)).toContain("No encuentro ese archivo");
  });
});
