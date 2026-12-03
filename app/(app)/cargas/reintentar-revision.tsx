"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reintentarRevision } from "./acciones";

/** Para una carga en revisión: el servidor solo acepta el reintento pasados `minutos`. */
export function ReintentarRevision({ cargaId, minutos }: { cargaId: string; minutos: number }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [mensaje, setMensaje] = useState<{ error: boolean; texto: string } | null>(null);

  function reintentar() {
    iniciar(async () => {
      const r = await reintentarRevision(cargaId);
      setMensaje({ error: r.tipo === "error", texto: r.mensaje ?? "" });
      router.refresh();
    });
  }

  return (
    <div className="mt-1 max-w-[320px] text-xs">
      <p className="text-gris-texto">Si pasan más de {minutos} minutos sin resultado, reinténtala.</p>
      <button type="button" onClick={reintentar} disabled={pendiente} className="mt-1 font-semibold text-azul hover:underline disabled:opacity-60">
        {pendiente ? "Revisando…" : "Reintentar revisión"}
      </button>
      {mensaje ? <p className={mensaje.error ? "mt-1 text-rojo" : "mt-1 text-gris-texto"}>{mensaje.texto}</p> : null}
    </div>
  );
}
