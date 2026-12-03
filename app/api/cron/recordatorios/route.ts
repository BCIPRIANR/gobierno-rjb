import { NextResponse, type NextRequest } from "next/server";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { registrarAuditoria } from "@/lib/auditoria";
import { enviarRecordatorios } from "@/lib/notificaciones/eventos";
import { reprocesarAtascadas } from "@/lib/cargas/procesar";
import { periodoDeReporte, periodoDesdeMes } from "@/lib/periodos";

/**
 * Tarea diaria. Lo invoca Vercel Cron (ver vercel.json) con
 * `Authorization: Bearer ${CRON_SECRET}`. Acepta `?mes=YYYY-MM` para forzar un periodo.
 * 1) Reprocesa cargas que quedaron en `procesando` (servidor reiniciado a mitad de la revisión).
 * 2) Envía los recordatorios de carga.
 */
export async function GET(request: NextRequest) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto) {
    return NextResponse.json({ error: "CRON_SECRET no está configurado en el servidor." }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  const periodo = periodoDesdeMes(request.nextUrl.searchParams.get("mes")) ?? periodoDeReporte();
  const admin = crearClienteAdmin();

  const reproceso = await reprocesarAtascadas(admin);
  if (reproceso.revisadas > 0) {
    await registrarAuditoria({ usuarioId: null, accion: "procesar_carga", entidad: "cargas", detalle: { origen: "cron", ...reproceso } });
  }

  const resumen = await enviarRecordatorios(admin, periodo);
  await registrarAuditoria({
    usuarioId: null,
    accion: "enviar_recordatorios",
    entidad: "notificaciones",
    detalle: { ...resumen },
  });

  return NextResponse.json({ ...resumen, reproceso });
}
