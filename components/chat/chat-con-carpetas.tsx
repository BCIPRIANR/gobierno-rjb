"use client";

import { useState } from "react";
import type { ArchivoAnalisis, CarpetaAnalisis } from "@/lib/chat/carpetas";
import { sugerenciasParaArchivo } from "@/lib/chat/validacion";
import { ChatCliente } from "./chat-cliente";
import { PanelCarpetas } from "./panel-carpetas";

/**
 * Chat + panel lateral de carpetas. Al seleccionar un archivo, las sugerencias cambian a
 * preguntas sobre ese archivo (nombran archivo y carpeta para que el modelo lo ubique).
 * En móvil el panel se pliega.
 */
export function ChatConCarpetas({
  conversacionId,
  sugerencias,
  iaDisponible,
  carpetas,
}: {
  conversacionId: string;
  sugerencias: string[];
  iaDisponible: boolean;
  carpetas: CarpetaAnalisis[];
}) {
  // Solo se guardan los ids: el archivo y la carpeta se derivan de las props en cada render,
  // así un archivo eliminado o renombrado nunca queda "seleccionado" con datos viejos.
  const [ids, setIds] = useState<{ archivoId: string; carpetaId: string } | null>(null);
  const [panelAbierto, setPanelAbierto] = useState(false);

  const carpetaSel = ids ? carpetas.find((c) => c.id === ids.carpetaId) : undefined;
  const archivoSel = carpetaSel?.archivos.find((a) => a.id === ids?.archivoId);
  const seleccion = carpetaSel && archivoSel ? { archivo: archivoSel, carpeta: carpetaSel } : null;
  const setSeleccion = (s: { archivo: ArchivoAnalisis; carpeta: CarpetaAnalisis } | null) => setIds(s ? { archivoId: s.archivo.id, carpetaId: s.carpeta.id } : null);

  const sugerenciasActivas = seleccion ? sugerenciasParaArchivo(seleccion.archivo.nombre_archivo, seleccion.carpeta.nombre) : sugerencias;
  const totalArchivos = carpetas.reduce((n, c) => n + c.archivos.length, 0);

  return (
    <div className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start">
      <div className="lg:sticky lg:top-20">
        <button
          type="button"
          onClick={() => setPanelAbierto((v) => !v)}
          aria-expanded={panelAbierto}
          aria-controls="panel-carpetas"
          className="boton boton-secundario h-10 w-full justify-between text-sm lg:hidden"
        >
          <span>Mis carpetas de análisis</span>
          <span className="chip chip-gris">
            {carpetas.length} {carpetas.length === 1 ? "carpeta" : "carpetas"} · {totalArchivos} {totalArchivos === 1 ? "archivo" : "archivos"}
          </span>
        </button>
        <div id="panel-carpetas" className={(panelAbierto ? "mt-3 block" : "hidden") + " lg:mt-0 lg:block"}>
          <PanelCarpetas
            carpetas={carpetas}
            archivoSeleccionado={seleccion?.archivo ?? null}
            onSeleccionar={(archivo, carpeta) => setSeleccion(archivo && carpeta ? { archivo, carpeta } : null)}
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2">
        {seleccion ? (
          <p role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-azul/30 bg-azul-50 px-3 py-2 text-xs text-navy">
            <span className="chip chip-azul">Archivo seleccionado</span>
            <span className="min-w-0 truncate font-medium">{seleccion.archivo.nombre_archivo}</span>
            <span className="text-gris-texto">· carpeta {seleccion.carpeta.nombre} · no validado por el sistema</span>
            <button type="button" onClick={() => setSeleccion(null)} className="ml-auto text-xs font-medium text-azul hover:underline">
              Quitar
            </button>
          </p>
        ) : null}
        <ChatCliente conversacionId={conversacionId} sugerencias={sugerenciasActivas} iaDisponible={iaDisponible} />
      </div>
    </div>
  );
}
