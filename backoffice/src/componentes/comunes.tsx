// Piezas comunes de las pantallas: encabezado, tarjetas, insignias, pestañas, tablas (TanStack Table) y paginación.
import { cn, Aviso, Button, Cargando } from '@mundo/ui'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { mensajeHumano } from '@/lib/errores'

export function Pagina({
  titulo,
  descripcion,
  acciones,
  children,
}: {
  titulo: string
  descripcion?: string
  acciones?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold md:text-3xl">{titulo}</h1>
          {descripcion && <p className="mt-1 text-suave">{descripcion}</p>}
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </div>
      {children}
    </div>
  )
}

export function Tarjeta({
  titulo,
  acciones,
  children,
  className,
  ...resto
}: {
  titulo?: string
  acciones?: ReactNode
  children: ReactNode
  className?: string
} & Omit<React.HTMLAttributes<HTMLElement>, 'title'>) {
  return (
    <section className={cn('rounded-xl border-2 border-borde bg-superficie p-4', className)} {...resto}>
      {(titulo || acciones) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {titulo && <h2 className="text-lg font-bold">{titulo}</h2>}
          {acciones}
        </div>
      )}
      {children}
    </section>
  )
}

const TONOS = {
  neutro: 'border-borde bg-superficie2 text-texto',
  ok: 'border-ok text-ok',
  aviso: 'border-aviso text-aviso',
  error: 'border-error text-error',
  info: 'border-acento text-acento',
} as const

export function Insignia({ tono = 'neutro', children, ...resto }: { tono?: keyof typeof TONOS; children: ReactNode } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-bold whitespace-nowrap', TONOS[tono])} {...resto}>
      {children}
    </span>
  )
}

export function Vacio({ texto = 'No hay nada para mostrar.' }: { texto?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 py-10 text-suave" data-testid="vacio">
      <Inbox className="size-8" aria-hidden />
      <p>{texto}</p>
    </div>
  )
}

/** Estado de una consulta: cargando / error con reintento. Devuelve `null` si hay datos (el llamador renderiza). */
export function EstadoConsulta({ q }: { q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isPending) return <div className="py-8 text-center"><Cargando /></div>
  if (q.isError)
    return (
      <Aviso tipo="error">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{mensajeHumano(q.error)}</span>
          <Button onClick={() => void q.refetch()}>Reintentar</Button>
        </div>
      </Aviso>
    )
  return null
}

export function Pestanas<T extends string>({
  valor,
  onCambiar,
  opciones,
}: {
  valor: T
  onCambiar: (v: T) => void
  opciones: { valor: T; etiqueta: string; cuenta?: number }[]
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b-2 border-borde" data-testid="pestanas">
      {opciones.map((o) => (
        <button
          key={o.valor}
          role="tab"
          type="button"
          aria-selected={o.valor === valor}
          onClick={() => onCambiar(o.valor)}
          data-testid={`pestana-${o.valor}`}
          className={cn(
            'min-h-11 shrink-0 border-b-4 px-4 font-semibold whitespace-nowrap',
            o.valor === valor ? 'border-marca text-texto' : 'border-transparent text-suave hover:text-texto',
          )}
        >
          {o.etiqueta}
          {o.cuenta ? <span className="ml-2 rounded-full bg-marca px-2 py-0.5 text-xs text-marcatexto">{o.cuenta}</span> : null}
        </button>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------------------------------------ tablas
export function Tabla<T>({
  columnas,
  datos,
  vacio,
  onFila,
  testId,
}: {
  columnas: ColumnDef<T, unknown>[]
  datos: T[]
  vacio?: string
  onFila?: (fila: T) => void
  testId?: string
}) {
  const t = useReactTable({ data: datos, columns: columnas, getCoreRowModel: getCoreRowModel() })
  if (datos.length === 0) return <Vacio texto={vacio} />
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0" data-testid={testId}>
      <table className="w-full min-w-max border-collapse text-left text-sm md:text-base">
        <thead className="text-xs uppercase tracking-wide text-suave">
          {t.getHeaderGroups().map((g) => (
            <tr key={g.id}>
              {g.headers.map((h) => (
                <th key={h.id} className="border-b-2 border-borde px-3 py-2 font-bold" style={{ textAlign: (h.column.columnDef.meta as { alinear?: string } | undefined)?.alinear === 'der' ? 'right' : 'left' }}>
                  {flexRender(h.column.columnDef.header, h.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {t.getRowModel().rows.map((r) => (
            <tr
              key={r.id}
              onClick={onFila ? () => onFila(r.original) : undefined}
              className={cn('border-b border-borde', onFila && 'cursor-pointer hover:bg-superficie2')}
              data-testid="fila"
            >
              {r.getVisibleCells().map((c) => (
                <td key={c.id} className="px-3 py-2.5 align-middle" style={{ textAlign: (c.column.columnDef.meta as { alinear?: string } | undefined)?.alinear === 'der' ? 'right' : 'left' }}>
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export const derecha = { alinear: 'der' } as const

// ------------------------------------------------------------------------------------------------ paginación
export const TAM_PAGINA = 25

export function usePaginacion(tam = TAM_PAGINA) {
  const [offset, setOffset] = useState(0)
  return { limit: tam, offset, setOffset, reiniciar: () => setOffset(0) }
}

export function Paginador({ total, limit, offset, onCambiar }: { total: number; limit: number; offset: number; onCambiar: (offset: number) => void }) {
  if (total <= limit) return total > 0 ? <p className="text-sm text-suave">{total} resultado{total === 1 ? '' : 's'}</p> : null
  const desde = offset + 1
  const hasta = Math.min(offset + limit, total)
  return (
    <div className="flex items-center justify-between gap-3" data-testid="paginador">
      <span className="text-sm text-suave">
        {desde}–{hasta} de {total}
      </span>
      <div className="flex gap-2">
        <Button tamano="icono" aria-label="Página anterior" disabled={offset === 0} onClick={() => onCambiar(Math.max(0, offset - limit))}>
          <ChevronLeft className="size-5" />
        </Button>
        <Button tamano="icono" aria-label="Página siguiente" disabled={offset + limit >= total} onClick={() => onCambiar(offset + limit)}>
          <ChevronRight className="size-5" />
        </Button>
      </div>
    </div>
  )
}

export function useDebounced<T>(valor: T, ms = 300): T {
  const [v, setV] = useState(valor)
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms)
    return () => clearTimeout(t)
  }, [valor, ms])
  return v
}

/** Rejilla de campos de formulario que pasa a una columna en el celular. */
export function Rejilla({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  return <div className={cn('grid gap-3', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-3', cols === 4 && 'sm:grid-cols-2 lg:grid-cols-4')}>{children}</div>
}

/** Cifra grande con rótulo (para el inicio y los resúmenes). */
export function Cifra({ rotulo, valor, detalle, tono, testId }: { rotulo: string; valor: ReactNode; detalle?: ReactNode; tono?: 'ok' | 'error' | 'aviso'; testId?: string }) {
  return (
    <div className="rounded-xl border-2 border-borde bg-superficie p-4" data-testid={testId}>
      <p className="text-sm font-semibold text-suave">{rotulo}</p>
      <p className={cn('mt-1 text-2xl font-extrabold num md:text-3xl', tono === 'ok' && 'text-ok', tono === 'error' && 'text-error', tono === 'aviso' && 'text-aviso')}>{valor}</p>
      {detalle && <p className="mt-1 text-sm text-suave">{detalle}</p>}
    </div>
  )
}
