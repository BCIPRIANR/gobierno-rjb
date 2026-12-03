import type { EstadoAccion } from "@/app/(app)/admin/acciones";

/** Resultado de una acción de administración; muestra una vez el secreto generado (contraseña). */
export function MensajeAccion({ estado }: { estado: EstadoAccion }) {
  if (!estado.mensaje) return null;
  const exito = estado.tipo === "exito";
  return (
    <div
      role={exito ? "status" : "alert"}
      className={
        exito
          ? "rounded-md border border-turquesa/40 bg-turquesa/5 px-3 py-2 text-sm text-navy"
          : "rounded-md border border-rojo/30 bg-rojo/5 px-3 py-2 text-sm text-rojo"
      }
    >
      <p>{estado.mensaje}</p>
      {estado.secreto ? (
        <p className="mt-2 select-all rounded-md border border-gris-borde bg-white px-3 py-2 font-mono text-base tracking-wide text-navy">{estado.secreto}</p>
      ) : null}
    </div>
  );
}
