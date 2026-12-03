import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Todas las pantallas dependen de la sesión del usuario (RLS), así que se
  // renderizan de forma dinámica. Cache Components exigiría envolver cada
  // lectura de sesión en <Suspense>; no aporta valor en este sistema.
  cacheComponents: false,
  // Los .xlsx suben directo a Supabase Storage con URL firmada; por las Server
  // Actions solo viajan datos pequeños (límite por defecto de 1 MB).
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
