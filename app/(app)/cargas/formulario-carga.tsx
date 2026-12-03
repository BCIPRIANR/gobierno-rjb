"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { crearClienteNavegador } from "@/lib/supabase/client";
import { MIME_XLSX, tieneRevision, validarArchivoXlsx } from "@/lib/cargas/validacion";
import { formatearTamano } from "@/lib/formato";
import { consultarEstadoCarga, prepararCarga, registrarCarga, type EstadoSubida } from "./acciones";

export type EmpresaOpcion = { id: string; nombre: string; es_demo: boolean };
export type TipoOpcion = { codigo: string; nombre: string; periodicidad: "mensual" | "anual"; obligatorio: boolean };

type Fase = "inactivo" | "preparando" | "subiendo" | "registrando" | "revisando";

const TEXTO_FASE: Record<Fase, string> = {
  inactivo: "Subir archivo",
  preparando: "Preparando…",
  subiendo: "Subiendo archivo…",
  registrando: "Registrando…",
  revisando: "Revisando el archivo…",
};

/** Cada cuánto se consulta el estado y cuánto tiempo como máximo (2 s × 90 = 3 min). */
const INTERVALO_MS = 2000;
const MAX_CONSULTAS = 90;

const estadoInicial: EstadoSubida = { tipo: null, mensaje: null };

function esperar(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export function FormularioCarga({
  empresas,
  tipos,
  mesPorDefecto,
}: {
  empresas: EmpresaOpcion[];
  tipos: TipoOpcion[];
  mesPorDefecto: string;
}) {
  const router = useRouter();
  const [archivo, setArchivo] = useState<{ nombre: string; tamano: number } | null>(null);
  const [errorArchivo, setErrorArchivo] = useState<string | null>(null);
  const [fase, setFase] = useState<Fase>("inactivo");
  const [estado, setEstado] = useState<EstadoSubida>(estadoInicial);
  const formRef = useRef<HTMLFormElement>(null);

  const enviando = fase !== "inactivo";
  const sinEmpresas = empresas.length === 0;
  const tipoPorDefecto = tipos.find((t) => tieneRevision(t.codigo))?.codigo ?? "";

  function alElegirArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) {
      setArchivo(null);
      setErrorArchivo(null);
      return;
    }
    const r = validarArchivoXlsx({ nombre: f.name, tamano: f.size });
    setArchivo({ nombre: f.name, tamano: f.size });
    setErrorArchivo(r.ok ? null : r.error);
  }

  /**
   * 1) el servidor valida y firma la subida · 2) el navegador sube directo a Storage ·
   * 3) el servidor registra la carga y la revisa · 4) se consulta el estado hasta que termine.
   */
  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const datos = new FormData(form);
    const f = datos.get("archivo");
    if (!(f instanceof File) || f.size === 0) {
      setEstado({ tipo: "error", mensaje: "Adjunta el archivo .xlsx que quieres cargar." });
      return;
    }
    const campos = {
      empresa_id: String(datos.get("empresa_id") ?? ""),
      tipo_archivo: String(datos.get("tipo_archivo") ?? ""),
      periodo: String(datos.get("periodo") ?? ""),
      caracter: String(datos.get("caracter") ?? ""),
    };

    setEstado(estadoInicial);
    setFase("preparando");
    try {
      const prep = await prepararCarga({ ...campos, nombre_archivo: f.name, tamano: f.size });
      if (!prep.ok) {
        setEstado({ tipo: "error", mensaje: prep.error });
        return;
      }

      setFase("subiendo");
      const { error: errorSubida } = await crearClienteNavegador()
        .storage.from("cargas")
        .uploadToSignedUrl(prep.ruta, prep.token, f, { contentType: MIME_XLSX, upsert: false });
      if (errorSubida) {
        setEstado({ tipo: "error", mensaje: "No se pudo subir el archivo. Revisa tu conexión e intenta de nuevo." });
        return;
      }

      setFase("registrando");
      const registro = await registrarCarga({ ...campos, id: prep.id, nombre_archivo: f.name });
      setEstado(registro);
      if (registro.tipo !== "exito") return;

      form.reset();
      setArchivo(null);
      setErrorArchivo(null);

      setFase("revisando");
      for (let i = 0; i < MAX_CONSULTAS; i += 1) {
        await esperar(INTERVALO_MS);
        const r = await consultarEstadoCarga(prep.id);
        if (r.estado === "procesando") continue;
        if (r.estado === "error") {
          setEstado({ tipo: "error", mensaje: r.mensaje });
        } else {
          setEstado({ tipo: r.tipo, mensaje: r.mensaje });
        }
        router.refresh();
        return;
      }
      setEstado({
        tipo: "exito",
        mensaje: "El archivo quedó registrado y sigue en revisión. El resultado aparecerá en el historial.",
      });
      router.refresh();
    } catch {
      setEstado({ tipo: "error", mensaje: "Ocurrió un error inesperado. Intenta de nuevo en un momento." });
    } finally {
      setFase("inactivo");
    }
  }

  return (
    <form ref={formRef} onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-navy">Empresa</span>
        <select name="empresa_id" required className="campo" defaultValue={empresas.length === 1 ? empresas[0].id : ""}>
          {empresas.length !== 1 ? <option value="">Elige una empresa</option> : null}
          {empresas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
              {e.es_demo ? " — DATOS DE DEMOSTRACIÓN" : ""}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-navy">Tipo de archivo</span>
        <select name="tipo_archivo" required className="campo" defaultValue={tipoPorDefecto}>
          {tipos.map((t) => {
            const disponible = tieneRevision(t.codigo);
            return (
              <option key={t.codigo} value={t.codigo} disabled={!disponible}>
                {t.nombre}
                {!disponible ? " (próximamente)" : t.obligatorio ? "" : " (opcional)"}
              </option>
            );
          })}
        </select>
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-navy">Periodo</span>
          <input name="periodo" type="month" required defaultValue={mesPorDefecto} className="campo" />
          <span className="text-xs text-gris-texto">Mes al que corresponden los datos.</span>
        </label>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-navy">Carácter</legend>
          <div className="flex h-11 items-center gap-5">
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="radio" name="caracter" value="preliminar" defaultChecked className="accent-azul" />
              Preliminar
            </label>
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="radio" name="caracter" value="definitivo" className="accent-azul" />
              Definitivo
            </label>
          </div>
          <span className="text-xs text-gris-texto">El Founder verá esta etiqueta junto al dato.</span>
        </fieldset>
      </div>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-navy">Archivo (.xlsx, máximo 20 MB)</span>
        <input
          name="archivo"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          onChange={alElegirArchivo}
          className="block w-full text-sm text-gris-texto file:mr-3 file:rounded-md file:border file:border-gris-borde file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-navy hover:file:bg-gris-fondo"
        />
        {archivo && !errorArchivo ? (
          <span className="text-xs text-gris-texto">
            {archivo.nombre} · {formatearTamano(archivo.tamano)}
          </span>
        ) : null}
        {errorArchivo ? <span className="text-xs text-rojo">{errorArchivo}</span> : null}
      </label>

      {estado.mensaje ? (
        <p
          role={estado.tipo === "exito" ? "status" : "alert"}
          className={
            estado.tipo === "exito"
              ? "rounded-md border border-turquesa/40 bg-turquesa/5 px-3 py-2 text-sm text-navy"
              : "rounded-md border border-rojo/30 bg-rojo/5 px-3 py-2 text-sm text-rojo"
          }
        >
          {estado.mensaje}
        </p>
      ) : null}

      <button type="submit" disabled={enviando || sinEmpresas || Boolean(errorArchivo)} className="boton boton-primario h-11 text-base">
        {TEXTO_FASE[fase]}
      </button>
      {fase === "revisando" ? (
        <p className="text-xs text-gris-texto">La revisión puede tardar hasta un minuto. Puedes esperar aquí o volver más tarde al historial.</p>
      ) : null}

      {sinEmpresas ? (
        <p className="text-sm text-gris-texto">No tienes empresas asignadas. Pide al administrador que te asigne una.</p>
      ) : null}
    </form>
  );
}
