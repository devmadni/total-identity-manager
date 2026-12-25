/** Loopback-only HTTP server that hosts the audit page and receives its result. */
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AUDIT_HTML, AUDIT_SCRIPT } from './page'

export interface AuditResult {
  data: Record<string, any>
  headers: Record<string, string>
}

export interface AuditSession {
  url: string
  result: Promise<AuditResult>
  close(): void
}

const CLIENT_HINTS = 'Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Model, Sec-CH-UA-Platform-Version, Sec-CH-UA-Full-Version-List, Sec-CH-UA-WoW64, Device-Memory, DPR, Viewport-Width'
const MAX_BODY = 1024 * 1024

const flatHeaders = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers)
      .filter(([k]) => !['content-length', 'content-type', 'cookie'].includes(k))
      .map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : String(v ?? '')])
  )

export async function startAudit(opts: { stun?: boolean; timeoutMs?: number; simulated?: Record<string, string> } = {}): Promise<AuditSession> {
  const token = randomBytes(24).toString('hex')
  let pageHeaders: Record<string, string> = {}
  let settle!: (r: AuditResult) => void
  let fail!: (e: Error) => void
  const result = new Promise<AuditResult>((res, rej) => {
    settle = res
    fail = rej
  })
  result.catch(() => {})

  let server: Server
  let timer: NodeJS.Timeout
  const close = (): void => {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }

  server = createServer((req, res) => {
    const port = (server.address() as AddressInfo).port
    // Reject other hosts (DNS rebinding) before looking at the path.
    if (req.headers.host !== `127.0.0.1:${port}`) return void res.writeHead(403).end()
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`)
    const base = {
      'Cache-Control': 'no-store',
      'Accept-CH': CLIENT_HINTS,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'"
    }
    if (req.method === 'GET' && url.pathname === '/audit.js') {
      return void res.writeHead(200, { ...base, 'Content-Type': 'text/javascript; charset=utf-8' }).end(AUDIT_SCRIPT)
    }
    if (url.searchParams.get('token') !== token) return void res.writeHead(403).end()
    if (req.method === 'GET' && url.pathname === '/') {
      pageHeaders = flatHeaders(req)
      return void res.writeHead(200, { ...base, 'Content-Type': 'text/html; charset=utf-8' }).end(AUDIT_HTML)
    }
    if (req.method === 'GET' && url.pathname === '/meta') {
      return void res.writeHead(200, { ...base, 'Content-Type': 'application/json' }).end(JSON.stringify({ simulated: opts.simulated ?? {} }))
    }
    if (req.method === 'POST' && url.pathname === '/result') {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk
        if (body.length > MAX_BODY) req.destroy()
      })
      req.on('end', () => {
        try {
          const data = JSON.parse(body) as Record<string, any>
          res.writeHead(204).end()
          // Navigation headers first; the later POST carries the requested high-entropy hints.
          const hints = Object.fromEntries(Object.entries(flatHeaders(req)).filter(([k]) => k.startsWith('sec-ch-') || k === 'device-memory' || k === 'dpr'))
          settle({ data, headers: { ...pageHeaders, ...hints } })
        } catch {
          res.writeHead(400).end()
        }
      })
      return
    }
    res.writeHead(404).end()
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  timer = setTimeout(() => {
    fail(new Error('The browser did not return audit results in time.'))
    close()
  }, opts.timeoutMs ?? 90_000)
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/?token=${token}${opts.stun ? '&stun=1' : ''}`,
    result,
    close
  }
}
