import type { ScanResult, Signal } from '../../shared/types'
import { HARDWARE_SCRIPT, mapHardware } from './hardware'
import { NETWORK_SCRIPT, WIFI_SCRIPT, mapNetwork, mapWifi, notCollected } from './network'
import { OS_SCRIPT, mapOs } from './os'
import { runPowerShell } from './powershell'

type Collector = { label: string; script: string; map: (raw: Record<string, any>) => Signal[] }

export const COLLECTORS: Collector[] = [
  { label: 'Hardware', script: HARDWARE_SCRIPT, map: mapHardware },
  { label: 'Operating system', script: OS_SCRIPT, map: mapOs },
  { label: 'Network', script: NETWORK_SCRIPT, map: mapNetwork },
  { label: 'Wi-Fi', script: WIFI_SCRIPT, map: mapWifi }
]

/** Runs every collector; a failure in one is reported and does not hide the others. */
export async function scanSystem(): Promise<ScanResult> {
  const results = await Promise.allSettled(
    COLLECTORS.map(async (c) => c.map(await runPowerShell<Record<string, any>>(c.script, {}, 120_000)))
  )
  const signals: Signal[] = []
  const errors: string[] = []
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') signals.push(...r.value)
    else errors.push(`${COLLECTORS[i]!.label}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`)
  })
  signals.push(...notCollected())
  return { signals, errors, scannedAt: new Date().toISOString() }
}
