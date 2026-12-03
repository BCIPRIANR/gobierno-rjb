import { NOMBRE_ROL, obtenerUsuarioActual } from "@/lib/auth";
import { menuParaRol } from "@/lib/navegacion";
import { NavegacionPrincipal } from "@/components/navegacion-principal";
import { cerrarSesion } from "@/app/(auth)/login/acciones";

export default async function LayoutApp({ children }: { children: React.ReactNode }) {
  const usuario = await obtenerUsuarioActual();
  const menu = menuParaRol(usuario.rol);
  const iniciales = usuario.nombre
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <>
      <header className="bg-navy text-white">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-[11px] font-bold tracking-wider">RJB</span>
            <div className="leading-tight">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/60">Grupo RJB</p>
              <h1 className="text-sm font-semibold sm:text-base">Gobierno Corporativo</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 sm:flex">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-turquesa text-xs font-semibold text-white">{iniciales}</span>
              <div className="leading-tight">
                <p className="text-sm font-medium">{usuario.nombre}</p>
                <p className="text-[11px] text-white/60">{NOMBRE_ROL[usuario.rol]}</p>
              </div>
            </div>
            <form action={cerrarSesion}>
              <button type="submit" className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium text-white/90 transition hover:bg-white/10">
                Salir
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="sticky top-0 z-20 border-b border-gris-borde bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto w-full max-w-7xl px-4">
          <NavegacionPrincipal elementos={menu} />
        </div>
      </div>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:py-8">{children}</main>

      <footer className="px-4 py-5 text-center text-[11px] text-gris-suave">
        Grupo RJB · Estado del dato siempre visible: real · calculado · meta · N/D
      </footer>
    </>
  );
}
