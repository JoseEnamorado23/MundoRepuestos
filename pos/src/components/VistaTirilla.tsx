// Renderizador HTML de la tirilla (80/58 mm): MISMA fuente de datos que el ESC/POS (`Tirilla`), otro renderizador.
import JsBarcode from 'jsbarcode'
import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Kbd, Modal } from '@/components/ui'
import { ajustarTirilla, textoDeBloque, type Bloque, type Tirilla } from '@/hardware/tirilla'
import { useCajonSimulado, useVistaPrevia } from '@/stores/vistaPrevia'
import { cn } from '@/lib/utils'

function Qr({ datos }: { datos: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    void QRCode.toDataURL(datos, { margin: 1, width: 180 }).then(setUrl)
  }, [datos])
  return url ? <img src={url} alt="Código QR de la factura" className="mx-auto my-1 size-36" /> : null
}

function Barras({ datos }: { datos: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useEffect(() => {
    if (ref.current)
      JsBarcode(ref.current, datos, { format: 'CODE128', height: 44, displayValue: true, fontSize: 12, margin: 0 })
  }, [datos])
  return <svg ref={ref} role="img" aria-label={`Código de barras ${datos}`} className="mx-auto my-1 max-w-full" />
}

/**
 * Una línea de la vista previa: el texto YA viene ajustado al ancho del papel (`ajustarTirilla`) y se muestra tal cual
 * (`white-space: pre`, monoespaciada, ancho exacto en `ch`): el navegador no vuelve a partir nada.
 */
function Linea({ b, cols }: { b: Bloque; cols: number }) {
  const texto = textoDeBloque(b, cols)
  if (texto !== null) {
    const negrita = (b.t === 'texto' || b.t === 'fila') && b.negrita
    const grande = (b.t === 'texto' || b.t === 'fila') && b.grande
    return (
      <div
        className={cn('tirilla-linea', negrita && 'font-bold', grande && b.t === 'texto' && 'tirilla-doble', grande && b.t === 'fila' && 'tirilla-alta')}
        data-linea
      >
        {texto || ' '}
      </div>
    )
  }
  switch (b.t) {
    case 'qr':
      return <Qr datos={b.datos} />
    case 'barras':
      return <Barras datos={b.datos} />
    case 'espacio':
      return <div className="tirilla-linea" style={{ height: `${(b.n ?? 1) * 1.25}em` }} />
    case 'corte':
      return <div className="tirilla-corte my-2 border-t-2 border-dashed border-neutral-400 text-center text-[10px] text-neutral-500">✂ corte</div>
    default:
      return null
  }
}

export function VistaTirilla({ tirilla, ancho, probar = true }: { tirilla: Tirilla; ancho: 80 | 58; probar?: boolean }) {
  const ajustada = useMemo(() => ajustarTirilla(tirilla), [tirilla])
  return (
    <div className={cn('tirilla', ancho === 80 ? 'w80' : 'w58')} data-testid={probar ? 'tirilla' : undefined}>
      <div className="tirilla-texto" style={{ width: `${ajustada.columnas}ch` }} data-columnas={ajustada.columnas}>
        {ajustada.bloques.map((b, i) => (
          <Linea key={i} b={b} cols={ajustada.columnas} />
        ))}
      </div>
    </div>
  )
}

/**
 * Copia SOLO para imprimir, colgada de `body`: al imprimir se muestra únicamente esta (CSS `@media print` en
 * `index.css`), sin el modal, sus botones ni el scroll. Fuera de la impresión queda fuera de pantalla para poder medirla.
 */
function ZonaImpresion({ tirilla, ancho }: { tirilla: Tirilla; ancho: 80 | 58 }) {
  const ref = useRef<HTMLDivElement>(null)
  const [altoMm, setAltoMm] = useState<number | null>(null)

  // El alto de la hoja = el alto real de la tirilla, para que el PDF sea una tirilla y no una hoja grande.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const medir = () => setAltoMm(Math.ceil(((el.getBoundingClientRect().height / 96) * 25.4 + 2) * 10) / 10)
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [tirilla, ancho])

  return createPortal(
    <div className="solo-impresion" id="zona-impresion" ref={ref} aria-hidden="true">
      <style>{`@media print { @page { size: ${ancho}mm ${altoMm ?? 297}mm; margin: 0 } }`}</style>
      <VistaTirilla tirilla={tirilla} ancho={ancho} probar={false} />
    </div>,
    document.body,
  )
}

/** Vista previa en pantalla (modo navegador) con impresión por window.print. */
export function VistaPreviaModal() {
  const { tirilla, ancho, cerrar } = useVistaPrevia()
  return (
    <Modal abierto={!!tirilla} onCerrar={cerrar} titulo="Vista previa de la tirilla" descripcion={`Papel de ${ancho} mm`} ancho="md">
      {tirilla && (
        <>
          <div className="max-h-[60vh] overflow-auto rounded-lg border-2 border-borde bg-neutral-200 p-3">
            <div className="tirilla-pantalla">
              <VistaTirilla tirilla={tirilla} ancho={ancho} />
            </div>
          </div>
          <ZonaImpresion tirilla={tirilla} ancho={ancho} />
          <div className="mt-4 flex justify-end gap-3">
            <Button variante="secundario" onClick={cerrar}>
              Cerrar <Kbd>Esc</Kbd>
            </Button>
            <Button variante="primario" autoFocus onClick={() => window.print()}>
              <Printer className="size-5" aria-hidden /> Imprimir / Guardar como PDF
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}

/** Aviso del cajón simulado (modo navegador). */
export function CajonSimulado() {
  const { visible, ocultar } = useCajonSimulado()
  useEffect(() => {
    if (!visible) return
    const t = window.setTimeout(ocultar, 4000)
    return () => window.clearTimeout(t)
  }, [visible, ocultar])
  if (!visible) return null
  return (
    <div role="status" data-testid="cajon-abierto" className="fixed right-3 top-24 z-[60] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border-2 border-ok bg-superficie px-3 py-2 text-base font-semibold shadow-xl">
      💰 Cajón monedero abierto (simulado)
    </div>
  )
}
