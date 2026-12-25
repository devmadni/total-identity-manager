import type { Category, Classification, Exposure, Signal, SignalStatus } from '../../shared/types'

export interface Def {
  group: string
  name: string
  exposure: Exposure
  classes: Classification[]
  source: string
  limitation: string
  sensitive?: boolean
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.map(formatValue).filter(Boolean).join(', ')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v).trim()
}

export const asArray = <T>(v: T | T[] | null | undefined): T[] =>
  v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]

export const gb = (bytes: unknown): string =>
  typeof bytes === 'number' && bytes > 0 ? `${(bytes / 1024 ** 3).toFixed(1)} GiB` : ''

export const slug = (s: string): string =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Builds a signal. An empty value is reported as unavailable, never invented. */
export function sig(category: Category, def: Def, value: unknown, status?: SignalStatus): Signal {
  const text = formatValue(value)
  const resolved: SignalStatus = status ?? (text === '' ? 'unavailable' : 'collected')
  return {
    id: `${category}.${slug(def.group)}.${slug(def.name)}`,
    category,
    group: def.group,
    name: def.name,
    value: text === '' ? (resolved === 'collected' ? '' : 'Not available') : text,
    status: resolved,
    exposure: def.exposure,
    classes: def.classes,
    sensitive: def.sensitive ?? false,
    source: def.source,
    limitation: def.limitation
  }
}

/** Factory that shares group/source/exposure/classes between related rows. */
export function group(category: Category, base: Omit<Def, 'name'>) {
  return (name: string, value: unknown, over: Partial<Def> & { status?: SignalStatus } = {}): Signal =>
    sig(category, { ...base, name, ...over }, value, over.status)
}

/** Replace signals sharing an id, keeping the order of first appearance. */
export function mergeSignals(existing: Signal[], incoming: Signal[]): Signal[] {
  const map = new Map(existing.map((s) => [s.id, s]))
  for (const s of incoming) map.set(s.id, s)
  return [...map.values()]
}
