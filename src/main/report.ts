/** Module 10: inventory comparison and JSON / CSV / HTML (PDF) reports. */
import { CLASSIFICATION_LABELS, type DiffRow, type LogEntry, type Signal, type Snapshot, type SnapshotMeta } from '../shared/types'

/** Values that change on their own and would drown real configuration changes. */
const VOLATILE = /(available-ram|uptime|local-date-and-time|total-routes|link-speed|\.signal$|rate-mbps|storage-quota|window-inner-size|\.free|volume-)/

export function diffSignals(before: Signal[], after: Signal[]): DiffRow[] {
  const a = new Map(before.map((s) => [s.id, s]))
  const b = new Map(after.map((s) => [s.id, s]))
  return [...new Set([...a.keys(), ...b.keys()])].map((id) => {
    const x = a.get(id)
    const y = b.get(id)
    const ref = (y ?? x)!
    const change: DiffRow['change'] = !x ? 'added' : !y ? 'removed'
      : x.value === y.value || VOLATILE.test(id) ? 'unchanged' : 'changed'
    return { id, name: ref.name, group: `${ref.category} / ${ref.group}`, change, before: x?.value ?? '', after: y?.value ?? '', sensitive: ref.sensitive }
  })
}

export const redact = (signals: Signal[]): Signal[] =>
  signals.map((s) => (s.sensitive && s.status === 'collected' ? { ...s, value: '[redacted]' } : s))

export interface ReportInput {
  signals: Signal[]
  snapshots: SnapshotMeta[]
  /** Oldest and newest snapshots, used for the before/after comparison. */
  compare: { before: Snapshot; after: Snapshot } | null
  history: LogEntry[]
  redacted: boolean
}

export function buildReport(input: ReportInput) {
  const clean = (s: Signal[]) => (input.redacted ? redact(s) : s)
  const signals = clean(input.signals)
  const count = <K extends string>(keys: K[]) =>
    keys.reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {} as Record<K, number>)

  let comparison = null
  if (input.compare) {
    const { before, after } = input.compare
    const sensitive = new Set([...before.signals, ...after.signals].filter((s) => s.sensitive).map((s) => s.id))
    comparison = {
      before: { label: before.label, at: before.createdAt },
      after: { label: after.label, at: after.createdAt },
      changes: diffSignals(before.signals, after.signals)
        .filter((r) => r.change !== 'unchanged')
        .map((r) => (input.redacted && sensitive.has(r.id) ? { ...r, before: r.before && '[redacted]', after: r.after && '[redacted]' } : r))
    }
  }
  return {
    application: 'Total Identity Manager',
    generatedAt: new Date().toISOString(),
    redacted: input.redacted,
    notice: 'Software privacy settings change what programs and websites observe; they do not change physical hardware identity.',
    summary: {
      signals: signals.length,
      byExposure: count(signals.map((s) => s.exposure)),
      byStatus: count(signals.map((s) => s.status)),
      byClassification: count(signals.flatMap((s) => s.classes))
    },
    inventory: signals,
    snapshots: input.snapshots,
    auditHistory: input.history.map((h) => ({ at: h.at, action: h.action, level: h.level, detail: h.detail })),
    comparison
  }
}

export type Report = ReturnType<typeof buildReport>

export const escapeHtml = (v: unknown): string =>
  String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function toCsv(signals: Signal[]): string {
  // A leading =, +, - or @ would be run as a formula by spreadsheet programs.
  const cell = (v: unknown) => {
    const s = String(v)
    return `"${(/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
  }
  const rows = signals.map((s) => [s.category, s.group, s.name, s.value, s.status, s.exposure, s.classes.map((c) => CLASSIFICATION_LABELS[c]).join('; '), s.sensitive, s.source, s.limitation])
  return [['Category', 'Group', 'Signal', 'Value', 'Status', 'Exposure', 'Classification', 'Sensitive', 'Source', 'Limitation'], ...rows]
    .map((r) => r.map(cell).join(',')).join('\r\n')
}

const short = (v: string): string => (v.length > 300 ? `${v.slice(0, 300)}… (${v.length} characters, full value in JSON)` : v)

export function toHtml(report: Report): string {
  const e = escapeHtml
  const table = (head: string[], rows: string[][]) =>
    `<table><thead><tr>${head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
  const categories = [...new Set(report.inventory.map((s) => s.category))]
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fingerprint audit report</title><style>
body{font:10px "Segoe UI",sans-serif;color:#111;margin:0}h1{font-size:20px;margin:0}h2{font-size:14px;margin:18px 0 6px;text-transform:capitalize}
table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #ccc;padding:3px 5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{background:#eef2ff}tr{break-inside:avoid}p{margin:4px 0}</style></head><body>
<h1>Total Identity Manager: fingerprint audit</h1>
<p>Generated ${e(report.generatedAt)} · ${report.summary.signals} signals · sensitive values ${report.redacted ? 'redacted' : 'INCLUDED'}</p>
<p>${e(report.notice)}</p>
<h2>Summary by exposure</h2>${table(['Exposure', 'Signals'], Object.entries(report.summary.byExposure).map(([k, v]) => [k, String(v)]))}
${categories.map((c) => `<h2>${e(c)}</h2>${table(['Signal', 'Actual value', 'Exposure', 'Classification'],
    report.inventory.filter((s) => s.category === c).map((s) => [`${s.group}: ${s.name}`, short(s.value), s.exposure, s.classes.map((x) => CLASSIFICATION_LABELS[x]).join(', ')]))}`).join('')}
<h2>Sources and limitations</h2>${table(['Category / group', 'Source', 'Limitation'],
    [...new Map(report.inventory.map((s) => [`${s.group}|${s.source}|${s.limitation}`, [`${s.category} / ${s.group}`, s.source, s.limitation]])).values()])}
${report.comparison ? `<h2>Before / after comparison</h2><p>${e(report.comparison.before.label)} → ${e(report.comparison.after.label)}</p>${table(['Signal', 'Change', 'Before', 'After'],
    report.comparison.changes.map((r) => [`${r.group}: ${r.name}`, r.change, short(r.before), short(r.after)]))}` : ''}
<h2>Privacy audit history</h2>${table(['Time', 'Action', 'Detail'], report.auditHistory.slice(0, 100).map((h) => [h.at, h.action, h.detail]))}
</body></html>`
}
