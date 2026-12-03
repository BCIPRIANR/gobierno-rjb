"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ElementoMenu } from "@/lib/navegacion";

/** Pestañas con subrayado; en móvil se desplazan horizontalmente. */
export function NavegacionPrincipal({ elementos }: { elementos: ElementoMenu[] }) {
  const ruta = usePathname();

  return (
    <nav aria-label="Principal" className="-mx-4 overflow-x-auto px-4">
      <ul className="flex gap-1">
        {elementos.map((el) => {
          const activo = ruta === el.href || ruta.startsWith(`${el.href}/`);
          return (
            <li key={el.href}>
              <Link
                href={el.href}
                aria-current={activo ? "page" : undefined}
                className={
                  "relative block whitespace-nowrap px-3 py-3 text-sm font-medium transition " +
                  (activo
                    ? "text-azul after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-azul"
                    : "text-gris-texto hover:text-navy")
                }
              >
                {el.etiqueta}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
