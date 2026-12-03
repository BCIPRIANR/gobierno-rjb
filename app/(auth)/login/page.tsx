import type { Metadata } from "next";
import { FormularioLogin } from "./formulario-login";

export const metadata: Metadata = { title: "Iniciar sesión" };

const MENSAJES: Record<string, string> = {
  "sin-perfil":
    "Tu cuenta existe pero aún no tiene perfil ni rol asignado. Pide al administrador que te dé de alta.",
};

export default async function PaginaLogin({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const siguiente = typeof params.siguiente === "string" ? params.siguiente : undefined;
  const motivo = typeof params.motivo === "string" ? MENSAJES[params.motivo] : undefined;

  return (
    <main className="flex flex-1 flex-col lg:flex-row">
      {/* Panel de marca */}
      <section className="flex flex-col justify-between bg-navy px-6 py-8 text-white lg:w-[46%] lg:px-14 lg:py-14">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-xs font-bold tracking-wider">RJB</span>
          <div className="leading-tight">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/60">Grupo RJB</p>
            <p className="text-sm font-semibold">Gobierno Corporativo</p>
          </div>
        </div>

        <div className="my-10 max-w-md lg:my-0">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">La información financiera del Grupo, en un solo lugar.</h1>
          <p className="mt-4 text-sm leading-relaxed text-white/70">
            Cargas validadas automáticamente, indicadores con trazabilidad hasta la celda de origen y un informe mensual listo para la Junta.
          </p>
          <ul className="mt-8 grid gap-3 text-sm text-white/80 sm:grid-cols-3">
            <li className="rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
              <p className="text-lg font-semibold text-white">Real · Calculado</p>
              <p className="text-xs text-white/60">Estado de cada dato</p>
            </li>
            <li className="rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
              <p className="text-lg font-semibold text-white">N/D</p>
              <p className="text-xs text-white/60">Nunca un cero inventado</p>
            </li>
            <li className="rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
              <p className="text-lg font-semibold text-white">2 páginas</p>
              <p className="text-xs text-white/60">Informe de Junta por empresa</p>
            </li>
          </ul>
        </div>

        <p className="text-[11px] text-white/50">Acceso restringido a usuarios autorizados del Grupo RJB.</p>
      </section>

      {/* Formulario */}
      <section className="flex flex-1 items-center justify-center px-4 py-10 lg:px-14">
        <div className="tarjeta w-full max-w-md p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-tight text-navy">Iniciar sesión</h2>
          <p className="mt-1 text-sm text-gris-texto">Usa el correo y la contraseña que te asignó el administrador.</p>

          {motivo ? (
            <p role="status" className="mt-4 rounded-lg border border-azul/30 bg-azul-50 px-3 py-2 text-sm text-navy">
              {motivo}
            </p>
          ) : null}

          <div className="mt-6">
            <FormularioLogin siguiente={siguiente} />
          </div>
        </div>
      </section>
    </main>
  );
}
