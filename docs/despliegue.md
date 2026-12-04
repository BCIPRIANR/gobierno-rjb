# Publicar la plataforma (Vercel + Supabase)

Guía para dejar la aplicación en una URL pública que el analista financiero y los gerentes puedan
abrir. El código ya está en GitHub (`BCIPRIANR/gobierno-rjb`) y la base de datos en Supabase; falta
el servidor web, que se publica en Vercel.

## 1. Antes de publicar

- La base de Supabase ya tiene las migraciones (`pnpm supabase db push --linked`).
- `pnpm verificar` pasa en local y `main` está al día en GitHub (`git push`).

## 2. Crear el proyecto en Vercel (una sola vez)

1. Entrar a [vercel.com](https://vercel.com) con la cuenta de GitHub → **Add New… → Project**.
2. Importar el repositorio `gobierno-rjb`. Vercel detecta Next.js; no cambiar build ni output.
3. En **Environment Variables** pegar, una por una, las de `.env.example` con sus valores reales
   (ambiente *Production*):

   | Variable | De dónde sale |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API (clave *service_role*; solo servidor) |
   | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_WORKSPACE_ID` | Ver sección 4 |
   | `CRON_SECRET` | Un texto aleatorio largo (`openssl rand -hex 32` o cualquier generador) |
   | `APP_URL` | La URL pública que Vercel asigne, p. ej. `https://gobierno-rjb.vercel.app` (se completa después del primer despliegue) |
   | `WHATSAPP_*`, `RESEND_API_KEY`, `EMAIL_REMITENTE` | Pueden quedar vacías: los avisos se desactivan solos |

4. **Deploy**. En dos o tres minutos la URL queda activa. Volver a *Settings → Environment
   Variables*, poner `APP_URL` con esa URL y hacer **Redeploy**.

Alternativa por terminal (mismo resultado):

```powershell
npm install -g vercel
```

```powershell
vercel login
```

```powershell
vercel link
```

```powershell
vercel --prod
```

Las variables se cargan con `vercel env add NOMBRE production` o desde el panel web.

## 3. Ajustes en Supabase para la URL pública

En Supabase → **Authentication → URL Configuration**:

- **Site URL**: la URL de Vercel.
- **Redirect URLs**: `https://<tu-dominio>.vercel.app/**`.

Sin esto, los inicios de sesión desde la URL pública se rechazan.

## 4. Clave de Anthropic (chat con IA e informe de Junta)

1. Entrar a [console.anthropic.com](https://console.anthropic.com) y crear una organización si no
   existe. En **Billing** cargar saldo: sin créditos la API responde 401/402.
2. **Settings → API Keys → Create Key**. Elegir el **workspace** del proyecto (recomendado) y
   copiar la clave una sola vez. Nunca pegarla en chats ni en el repositorio.
3. Dos tipos de clave:
   - **Clave de workspace** (empieza por `sk-ant-api…`): basta con `ANTHROPIC_API_KEY`.
   - **Clave de usuario** (empieza por `sk-ant-usr…`): además hay que poner `ANTHROPIC_WORKSPACE_ID`
     (Settings → Workspaces → id del workspace), si no la API devuelve "invalid x-api-key".
4. `ANTHROPIC_MODEL`: usar un modelo disponible en la cuenta, p. ej. `claude-sonnet-5-5` (rápido y
   económico) o `claude-opus-5-5`. Los modelos Fable solo están habilitados para organizaciones
   aprobadas; si la cuenta no lo tiene, la API responde 404 "model not found".
5. En local: editar `.env.local`, guardar y recargar la página (el servidor de desarrollo relee el
   archivo solo). En Vercel: *Settings → Environment Variables* → editar → **Redeploy**.

Prueba rápida de la clave desde PowerShell (muestra el modelo si la clave sirve):

```powershell
curl.exe -s https://api.anthropic.com/v1/messages -H "x-api-key: $env:ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" -d '{"model":"claude-sonnet-5-5","max_tokens":5,"messages":[{"role":"user","content":"hola"}]}'
```

Si una clave se compartió por un canal inseguro (chat, correo, captura), **revocarla** en API Keys
y crear otra.

## 5. Dar acceso al analista y a los gerentes

1. Entrar a la URL pública con el usuario administrador.
2. **Administración → Usuarios → Nuevo usuario**: nombre, correo, rol y empresas.
   - Analista financiero: rol **gerente** con las seis empresas (ve tableros, informes y chat).
     Si además va a cargar metas y definiciones de KPI, rol **admin**.
   - Contador de cada empresa: rol **contador** con su empresa (solo sube archivos).
3. El sistema genera una contraseña inicial de un solo uso: enviarla por un canal distinto al correo
   de acceso. La app aún no tiene pantalla para cambiarla: si se pierde o se filtra, el administrador genera otra desde la misma pantalla.
4. Enviar junto con el acceso el paquete `docs/paquete-analista/` (instructivo y plantillas).

## 6. Después del primer despliegue

- El cron diario (`vercel.json`, 13:00 UTC = 8:00 Colombia) reprocesa cargas atascadas y envía
  recordatorios; Vercel lo activa solo y exige `CRON_SECRET`.
- Cada `git push` a `main` publica una versión nueva; las ramas crean *previews* con su propia URL.
- Si algo falla en producción: Vercel → *Deployments → Logs*. En la app, **Inicio** muestra al
  admin los fallos del sistema registrados en `auditoria`.
