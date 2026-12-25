import { execFile } from 'node:child_process'
import { join } from 'node:path'

const POWERSHELL = join(
  process.env['SystemRoot'] ?? 'C:\\Windows',
  'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'
)

const PRELUDE = `
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
`

/**
 * Runs a constant, read-only PowerShell script and parses its JSON output.
 * Scripts must never be built from renderer input; pass user values through `env`.
 */
export function runPowerShell<T>(script: string, env: Record<string, string> = {}, timeoutMs = 60_000): Promise<T> {
  const encoded = Buffer.from(PRELUDE + script, 'utf16le').toString('base64')
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs, env: { ...process.env, ...env } },
      (error, stdout) => {
        const text = stdout.replace(/^﻿/, '').trim()
        if (!text) return reject(new Error(error?.message ?? 'PowerShell returned no output'))
        try {
          resolve(JSON.parse(text) as T)
        } catch {
          reject(new Error(`PowerShell returned invalid JSON: ${text.slice(0, 200)}`))
        }
      }
    )
  })
}
