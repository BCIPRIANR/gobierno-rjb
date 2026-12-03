# Gobierno Corporativo RJB

Plataforma de información financiera del Grupo RJB. Los contadores suben sus archivos mensuales por
el portal; el sistema los valida automáticamente, los normaliza en base de datos, calcula los KPI y
los muestra en tableros en línea. Cada mes arma el borrador del informe para la Junta Directiva
(dos páginas por empresa y una de resumen del Grupo) y un chat con IA responde preguntas usando solo
los indicadores calculados.

Las reglas del producto (principios, roles, formatos, semáforo contra meta) están en
[CLAUDE.md](CLAUDE.md). Los hallazgos de la auditoría técnica y su estado, en
[docs/auditoria](docs/auditoria/). Para publicar la aplicación (Vercel, Supabase, clave de
Anthropic, usuarios): [docs/despliegue.md](docs/despliegue.md). Lo que se envía al analista y a
los contadores (instructivo y plantillas de los archivos mensuales):
[docs/paquete-analista](docs/paquete-analista/).

## Stack

Next.js 16 (App Router, TypeScript estricto) + Tailwind · Supabase (Postgres, Auth, Storage, RLS) ·
SheetJS · Recharts · Anthropic SDK · WhatsApp Cloud API · Resend · Vercel.

## Levantar en local

Requisitos: Node 24, pnpm 12, una cuenta de Supabase.

```powershell
pnpm install
```

1. Copia `.env.example` a `.env.local` y completa las claves de Supabase (Settings › API). Las demás
   pueden quedar vacías: el chat, los avisos y el webhook se desactivan solos y lo dicen en pantalla.
2. Aplica el esquema al proyecto de Supabase y genera los tipos:

```powershell
pnpm supabase login
```

```powershell
pnpm supabase link --project-ref <ref>
```

```powershell
pnpm supabase db push
```

```powershell
pnpm supabase gen types typescript --linked > lib/supabase/tipos.ts
```

3. Crea el primer administrador en Supabase › Authentication › Add user y su fila en `perfiles`
   (rol `admin`). Desde ahí, los demás usuarios, las empresas asignadas, las metas y las
   definiciones de KPI se gestionan en `/admin` dentro de la aplicación.
4. Arranca el servidor:

```powershell
pnpm dev
```

## Pruebas

| Comando | Qué cubre | Necesita |
|---|---|---|
| `pnpm test` | Parser, checks, KPI, semáforo, informe, validaciones. Usa los fixtures anonimizados de `tests/fixtures/anonimizados/` | Nada |
| `pnpm test:reales` | Los mismos parsers con los archivos reales de `tests/fixtures/` | Archivos reales (no versionados) |
| `pnpm test:integracion` | Funciones SQL de cargas, Storage y herramientas del chat contra la base real | `.env.local` con service_role y `tests/fixtures/usuario-demo.txt` |
| `pnpm verificar` | lint + typecheck + test (lo mismo que corre CI) | Nada |

Para crear un fixture anonimizado a partir de un archivo real:

```powershell
pnpm anonimizar "tests/fixtures/INFORMES MULTI.xlsx" tests/fixtures/anonimizados/informes-multi.xlsx
```

El script conserva la estructura, reemplaza NIT y nombres de terceros y escala los montos con un
factor aleatorio que no se guarda.

Para regenerar las plantillas vacías de `docs/paquete-analista/plantillas/` (la prueba
`tests/plantillas.test.ts` comprueba que sigan siendo compatibles con los parsers):

```powershell
pnpm plantillas
```

## Estructura

```
app/(auth)/login          inicio de sesión
app/(app)/inicio          semáforo de cargas, avisos y fallos del sistema (admin)
app/(app)/cargas          portal del contador (subida directa a Storage, revisión automática)
app/(app)/gestion         Dashboard de Gestión mensual
app/(app)/informes        informe de Junta por empresa y resumen del Grupo
app/(app)/chat            chat con IA
app/(app)/admin           metas, usuarios y definiciones de KPI
app/api/chat              pregunta al asistente
app/api/whatsapp/webhook  mensajes entrantes de WhatsApp (firma de Meta)
app/api/cron/recordatorios tarea diaria: reproceso de cargas atascadas y recordatorios
lib/parser, lib/checks    lectura y controles de los archivos (puros)
lib/kpi, lib/informes     cálculo de KPI, semáforo y armado del informe
lib/ia                    herramientas, chat, límite de uso y redacción del informe
lib/notificaciones        WhatsApp, correo, plantillas y webhook entrante
supabase/migrations       esquema, RLS y funciones SQL
scripts/                  utilidades (anonimizar fixtures)
```

## Despliegue

Vercel con las variables de `.env.example` en Production (y Preview si se usa staging). El cron de
`vercel.json` llama a `/api/cron/recordatorios` cada día. El webhook de WhatsApp se registra en la app
de Meta con la URL pública de `/api/whatsapp/webhook` y el `WHATSAPP_VERIFY_TOKEN`.
