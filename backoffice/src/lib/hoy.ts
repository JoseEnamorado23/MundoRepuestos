// Textos de la pantalla «Hoy» (puros, con prueba).

/** «vs. jueves pasado a esta hora» (día en curso) o «vs. jueves pasado (día completo)» (día cerrado). `fecha` = YYYY-MM-DD. */
export function etiquetaComparacion(fecha: string, parcial: boolean): string {
  const dia = new Intl.DateTimeFormat('es-CO', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${fecha}T12:00:00Z`))
  return parcial ? `vs. ${dia} pasado a esta hora` : `vs. ${dia} pasado (día completo)`
}

/** Singular o plural de una alerta según su cantidad («1 solicitud … por aprobar» / «2 solicitudes … por aprobar»). */
export function textoAlerta(cantidad: number, textos: { uno: string; texto: string }): string {
  return cantidad === 1 ? textos.uno : textos.texto
}
