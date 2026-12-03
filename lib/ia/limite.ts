/** Límite de uso del chat por usuario (control de costo y abuso, auditoría H9). Puro. */

export const LIMITE_PREGUNTAS_HORA = 30;
export const VENTANA_LIMITE_MS = 60 * 60 * 1000;

/** `true` si con `preguntasEnVentana` ya hechas no se admite otra. */
export function excedeLimite(preguntasEnVentana: number, limite = LIMITE_PREGUNTAS_HORA): boolean {
  return preguntasEnVentana >= limite;
}

/** Inicio de la ventana móvil, en ISO. */
export function inicioVentana(ahora: Date = new Date(), ventanaMs = VENTANA_LIMITE_MS): string {
  return new Date(ahora.getTime() - ventanaMs).toISOString();
}

export function mensajeLimite(limite = LIMITE_PREGUNTAS_HORA): string {
  return `Alcanzaste el límite de ${limite} preguntas por hora. Espera un momento antes de seguir.`;
}
