import type { Database } from "./supabase/tipos";

/** Roles del sistema y su nombre en pantalla. Sin dependencias de servidor: lo usan también componentes de cliente. */
export type Rol = Database["public"]["Enums"]["rol_usuario"];

export const NOMBRE_ROL: Record<Rol, string> = {
  founder: "Founder",
  admin: "Administrador",
  gerente: "Gerente",
  contador: "Contador",
};
