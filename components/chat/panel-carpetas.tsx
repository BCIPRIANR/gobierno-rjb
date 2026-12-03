"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ArchivoAnalisis, CarpetaAnalisis } from "@/lib/chat/carpetas";
import { MAX_ARCHIVOS_POR_CARPETA, MAX_CARPETAS, MIME_XLSX, validarArchivoXlsx } from "@/lib/chat/validacion";
import { crearClienteNavegador } from "@/lib/supabase/client";
import { formatearFechaHora, formatearTamano } from "@/lib/formato";
import { crearCarpeta, eliminarArchivo, eliminarCarpeta, prepararSubidaArchivo, registrarArchivo, renombrarCarpeta } from "@/app/(app)/chat/acciones-carpetas";

type Fase = "inactivo" | "preparando" | "subiendo" | "leyendo";

const TEXTO_FASE: Record<Fase, string> = {
  inactivo: "Subir archivo",
  preparando: "Preparando…",
  subiendo: "Subiendo archivo…",
  leyendo: "Leyendo el libro…",
};

type Aviso = { tipo: "exito" | "error"; mensaje: string } | null;

/**
 * Panel "Mis carpetas de análisis": hasta 3 carpetas por usuario y 10 archivos .xlsx por
 * carpeta. Mismo flujo de subida que /cargas: preparar → subir directo a Storage → registrar.
 */
export function PanelCarpetas({
  carpetas,
  archivoSeleccionado,
  onSeleccionar,
}: {
  carpetas: CarpetaAnalisis[];
  archivoSeleccionado: ArchivoAnalisis | null;
  onSeleccionar: (archivo: ArchivoAnalisis | null, carpeta: CarpetaAnalisis | null) => void;
}) {
  const router = useRouter();
  const [creando, setCreando] = useState(false);
  const [nombreNueva, setNombreNueva] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);
  const llena = carpetas.length >= MAX_CARPETAS;

  async function ejecutar(accion: () => Promise<{ ok: true } | { ok: false; error: string }>, exito?: string) {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await accion();
      if (!r.ok) {
        setAviso({ tipo: "error", mensaje: r.error });
        return false;
      }
      if (exito) setAviso({ tipo: "exito", mensaje: exito });
      router.refresh();
      return true;
    } catch {
      setAviso({ tipo: "error", mensaje: "Ocurrió un error inesperado. Intenta de nuevo en un momento." });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function crear(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await ejecutar(() => crearCarpeta({ nombre: nombreNueva }));
    if (ok) {
      setNombreNueva("");
      setCreando(false);
    }
  }

  return (
    <aside aria-label="Mis carpetas de análisis" className="tarjeta flex flex-col gap-3 p-4">
      <div>
        <p className="rotulo">Mis carpetas de análisis</p>
        <p className="mt-1 text-xs text-gris-texto">
          Archivos Excel propios para que la IA los lea y te recomiende. No pasan por la validación del sistema ni entran a los tableros.
        </p>
      </div>

      {carpetas.length === 0 && !creando ? (
        <p className="text-sm text-gris-texto">Todavía no tienes carpetas. Crea una y sube hasta {MAX_ARCHIVOS_POR_CARPETA} archivos .xlsx.</p>
      ) : null}

      <ul className="flex flex-col gap-3">
        {carpetas.map((c) => (
          <Carpeta
            key={c.id}
            carpeta={c}
            ocupado={ocupado}
            archivoSeleccionado={archivoSeleccionado}
            onSeleccionar={(a) => onSeleccionar(a, a ? c : null)}
            ejecutar={ejecutar}
            setAviso={setAviso}
            alCambiar={() => router.refresh()}
          />
        ))}
      </ul>

      {creando ? (
        <form onSubmit={crear} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-navy">Nombre de la carpeta</span>
            <input
              value={nombreNueva}
              onChange={(e) => setNombreNueva(e.target.value)}
              maxLength={60}
              autoFocus
              placeholder="Ej. Presupuesto 2027"
              className="campo h-10 text-sm"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={ocupado || nombreNueva.trim().length === 0} className="boton boton-primario h-9 text-xs">
              Crear
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                setCreando(false);
                setNombreNueva("");
              }}
              className="boton boton-secundario h-9 text-xs"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={llena || ocupado}
            onClick={() => {
              setAviso(null);
              setCreando(true);
            }}
            className="boton boton-secundario h-9 text-xs"
          >
            + Nueva carpeta
          </button>
          <span className="text-center text-[11px] text-gris-suave">
            {llena ? `Máximo ${MAX_CARPETAS} carpetas` : `${carpetas.length} de ${MAX_CARPETAS} carpetas`}
          </span>
        </div>
      )}

      {aviso ? (
        <p
          role={aviso.tipo === "exito" ? "status" : "alert"}
          className={
            aviso.tipo === "exito"
              ? "rounded-md border border-turquesa/40 bg-turquesa/5 px-3 py-2 text-xs text-navy"
              : "rounded-md border border-rojo/30 bg-rojo/5 px-3 py-2 text-xs text-rojo"
          }
        >
          {aviso.mensaje}
        </p>
      ) : null}
    </aside>
  );
}

function Carpeta({
  carpeta,
  ocupado,
  archivoSeleccionado,
  onSeleccionar,
  ejecutar,
  setAviso,
  alCambiar,
}: {
  carpeta: CarpetaAnalisis;
  ocupado: boolean;
  archivoSeleccionado: ArchivoAnalisis | null;
  onSeleccionar: (archivo: ArchivoAnalisis | null) => void;
  ejecutar: (accion: () => Promise<{ ok: true } | { ok: false; error: string }>, exito?: string) => Promise<boolean>;
  setAviso: (a: Aviso) => void;
  alCambiar: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(carpeta.nombre);
  const [fase, setFase] = useState<Fase>("inactivo");
  const llena = carpeta.archivos.length >= MAX_ARCHIVOS_POR_CARPETA;
  const subiendo = fase !== "inactivo";

  async function renombrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ok = await ejecutar(() => renombrarCarpeta({ carpeta_id: carpeta.id, nombre }));
    if (ok) setEditando(false);
  }

  async function eliminar() {
    const n = carpeta.archivos.length;
    const detalle = n > 0 ? ` y sus ${n} ${n === 1 ? "archivo" : "archivos"}` : "";
    if (!window.confirm(`¿Eliminar la carpeta "${carpeta.nombre}"${detalle}? La IA dejará de verlos.`)) return;
    if (archivoSeleccionado && carpeta.archivos.some((a) => a.id === archivoSeleccionado.id)) onSeleccionar(null);
    await ejecutar(() => eliminarCarpeta({ carpeta_id: carpeta.id }), "Carpeta eliminada.");
  }

  async function eliminarUno(archivo: ArchivoAnalisis) {
    if (!window.confirm(`¿Eliminar "${archivo.nombre_archivo}"?`)) return;
    if (archivoSeleccionado?.id === archivo.id) onSeleccionar(null);
    await ejecutar(() => eliminarArchivo({ archivo_id: archivo.id }), "Archivo eliminado.");
  }

  /** 1) el servidor valida y firma · 2) el navegador sube directo a Storage · 3) el servidor lee e indexa. */
  async function subir(e: React.ChangeEvent<HTMLInputElement>) {
    const entrada = e.currentTarget;
    const f = entrada.files?.[0];
    if (!f) return;
    const validacion = validarArchivoXlsx({ nombre: f.name, tamano: f.size });
    if (!validacion.ok) {
      setAviso({ tipo: "error", mensaje: validacion.error });
      entrada.value = "";
      return;
    }
    setAviso(null);
    setFase("preparando");
    try {
      const prep = await prepararSubidaArchivo({ carpeta_id: carpeta.id, nombre_archivo: f.name, tamano: f.size });
      if (!prep.ok) {
        setAviso({ tipo: "error", mensaje: prep.error });
        return;
      }
      setFase("subiendo");
      const { error } = await crearClienteNavegador().storage.from("analisis").uploadToSignedUrl(prep.ruta, prep.token, f, { contentType: MIME_XLSX, upsert: false });
      if (error) {
        setAviso({ tipo: "error", mensaje: "No se pudo subir el archivo. Revisa tu conexión e intenta de nuevo." });
        return;
      }
      setFase("leyendo");
      const registro = await registrarArchivo({ carpeta_id: carpeta.id, archivo_id: prep.archivo_id, nombre_archivo: f.name });
      if (!registro.ok) {
        setAviso({ tipo: "error", mensaje: registro.error });
        return;
      }
      setAviso({ tipo: "exito", mensaje: `"${f.name}" quedó en "${carpeta.nombre}". Selecciónalo para preguntar sobre él.` });
      alCambiar();
    } catch {
      setAviso({ tipo: "error", mensaje: "Ocurrió un error inesperado. Intenta de nuevo en un momento." });
    } finally {
      setFase("inactivo");
      entrada.value = "";
    }
  }

  return (
    <li className="rounded-lg border border-gris-borde bg-gris-fondo/60 p-3">
      {editando ? (
        <form onSubmit={renombrar} className="flex flex-col gap-2">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoFocus className="campo h-9 text-sm" aria-label="Nuevo nombre" />
          <div className="flex gap-2">
            <button type="submit" disabled={ocupado || nombre.trim().length === 0} className="boton boton-primario h-8 px-3 text-xs">
              Guardar
            </button>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                setEditando(false);
                setNombre(carpeta.nombre);
              }}
              className="boton boton-secundario h-8 px-3 text-xs"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-navy" title={carpeta.nombre}>
              {carpeta.nombre}
            </p>
            <p className="text-[11px] text-gris-suave">
              {carpeta.archivos.length} de {MAX_ARCHIVOS_POR_CARPETA} archivos
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" disabled={ocupado || subiendo} onClick={() => setEditando(true)} className="rounded px-1.5 py-0.5 text-[11px] font-medium text-azul hover:bg-azul/10" aria-label={`Renombrar ${carpeta.nombre}`}>
              Renombrar
            </button>
            <button type="button" disabled={ocupado || subiendo} onClick={eliminar} className="rounded px-1.5 py-0.5 text-[11px] font-medium text-gris-texto hover:bg-rojo/10 hover:text-rojo" aria-label={`Eliminar ${carpeta.nombre}`}>
              Eliminar
            </button>
          </div>
        </div>
      )}

      {carpeta.archivos.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {carpeta.archivos.map((a) => {
            const activo = archivoSeleccionado?.id === a.id;
            return (
              <li key={a.id} className="flex items-stretch gap-1">
                <button
                  type="button"
                  onClick={() => onSeleccionar(activo ? null : a)}
                  aria-pressed={activo}
                  className={
                    "min-w-0 flex-1 rounded-md border px-2 py-1.5 text-left transition " +
                    (activo ? "border-azul bg-azul-50" : "border-transparent bg-white hover:border-gris-borde")
                  }
                >
                  <span className="block truncate text-xs font-medium text-navy" title={a.nombre_archivo}>
                    {a.nombre_archivo}
                  </span>
                  <span className="block text-[11px] text-gris-suave">
                    {formatearTamano(a.tamano)} · {formatearFechaHora(a.subido_en)}
                    {a.hojas.length > 0 ? ` · ${a.hojas.length} ${a.hojas.length === 1 ? "hoja" : "hojas"}` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={ocupado || subiendo}
                  onClick={() => eliminarUno(a)}
                  className="rounded-md px-2 text-sm text-gris-suave hover:bg-rojo/10 hover:text-rojo"
                  aria-label={`Eliminar ${a.nombre_archivo}`}
                  title="Eliminar archivo"
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      <label
        className={
          "mt-2 flex h-9 cursor-pointer items-center justify-center rounded-md border border-dashed text-xs font-medium transition " +
          (llena || subiendo || ocupado
            ? "cursor-not-allowed border-gris-borde text-gris-suave"
            : "border-azul/40 text-azul hover:bg-azul/5")
        }
      >
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="sr-only"
          disabled={llena || subiendo || ocupado}
          onChange={subir}
        />
        {llena ? `Máximo ${MAX_ARCHIVOS_POR_CARPETA} archivos` : TEXTO_FASE[fase]}
      </label>
    </li>
  );
}
