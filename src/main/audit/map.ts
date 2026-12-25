/** Module 6 (browser) and module 7 (advanced signals). Pure mapping of audit results. */
import type { Signal } from '../../shared/types'
import { asArray, gb, group } from '../collectors/signal'
import { isPrivateAddress } from '../collectors/network'
import type { AuditResult } from './server'

export interface AuditContext {
  /** Human label of the audited browser, e.g. "Environment: Work". */
  target: string
  /** OS timezone and core count, for consistency checks. */
  osTimezone?: string
  simulated?: boolean
}

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})

export function mapAudit({ data, headers }: AuditResult, ctx: AuditContext): Signal[] {
  const make = (category: 'browser' | 'advanced', grp: string, over: Partial<Parameters<typeof group>[1]> = {}) =>
    group(category, {
      group: grp, exposure: 'Browser',
      classes: ctx.simulated ? ['browser-dependent', 'simulated-in-environment'] : ['browser-dependent'],
      source: `Audit page in ${ctx.target}`,
      limitation: 'Varies by browser, version, profile settings and window placement.', ...over
    })
  const n = obj(data.navigator)
  const s = obj(data.screen)
  const intl = obj(data.intl)
  const gl = obj(data.webgl)
  const gl1 = obj(gl.webgl ?? gl.webgl2)
  const gpu = obj(data.webgpu)
  const canvas = obj(data.canvas)
  const audio = obj(data.audio)
  const fonts = obj(data.fonts)
  const css = obj(data.css)
  const apis = obj(data.apis)
  const store = obj(data.storage)
  const perms = obj(data.permissions)
  const media = obj(data.media)
  const rtc = obj(data.webrtc)
  const hints = obj(data.clientHints)

  const meta = make('browser', 'Audit')
  const nav = make('browser', 'Navigator')
  const scr = make('browser', 'Screen', { limitation: 'CSS pixels; changes with display scaling, zoom and monitor.' })
  const gfx = make('browser', 'Graphics', { classes: ['browser-dependent', 'hardware-bound'], limitation: 'Reflects GPU, driver and browser graphics backend together.' })
  const aud = make('browser', 'Audio', { limitation: 'A test result, not a hardware identifier; depends on the audio processing code path.' })
  const api = make('browser', 'APIs', { limitation: 'Presence of an API does not mean permission has been granted.' })
  const perm = make('browser', 'Permissions', { classes: ['browser-dependent', 'user-configurable'], limitation: 'State for the audit origin (127.0.0.1) in this profile only.' })

  const out: Signal[] = [
    meta('Audited browser', ctx.target, { exposure: 'None' }),
    nav('User-Agent', n.userAgent, { limitation: 'Chromium freezes parts of the User-Agent string; Client Hints carry the detail.' }),
    nav('Platform', n.platform),
    nav('Languages', n.languages, { classes: ['browser-dependent', 'user-configurable', 'simulated-in-environment'] }),
    nav('Vendor', n.vendor),
    nav('Hardware concurrency', n.hardwareConcurrency, { classes: ['browser-dependent', 'hardware-bound'] }),
    nav('Device memory (GB)', n.deviceMemory, { exposure: 'Partial', classes: ['browser-dependent', 'hardware-bound'], limitation: 'Deliberately rounded and capped by the browser.' }),
    nav('Cookies enabled', n.cookieEnabled, { classes: ['browser-dependent', 'user-configurable'] }),
    nav('Online', n.onLine),
    nav('Max touch points', n.maxTouchPoints),
    nav('Do Not Track', n.doNotTrack ?? 'Not set', { classes: ['browser-dependent', 'user-configurable'], limitation: 'A request to sites; most are not obliged to honour it.' }),
    nav('Global Privacy Control', n.gpc === undefined ? 'Not supported' : n.gpc),
    nav('Automation (webdriver)', n.webdriver, { limitation: 'True when the browser is driven by Playwright; sites can detect this.' }),
    nav('PDF viewer', n.pdfViewer),
    nav('Plugins', n.plugins),

    scr('Width', s.width), scr('Height', s.height),
    scr('Available width', s.availWidth), scr('Available height', s.availHeight),
    scr('Color depth', s.colorDepth), scr('Pixel depth', s.pixelDepth),
    scr('Device pixel ratio', s.dpr),
    scr('Window inner size', s.innerWidth ? `${s.innerWidth}x${s.innerHeight}` : ''),
    scr('Orientation', s.orientation),

    gfx('WebGL vendor', gl1.unmaskedVendor ?? gl1.vendor),
    gfx('WebGL renderer', gl1.unmaskedRenderer ?? gl1.renderer),
    gfx('WebGL version', [gl1.version, gl1.shading]),
    gfx('WebGL 2 available', Boolean(gl.webgl2)),
    gfx('WebGL extensions', gl1.extensions),
    gfx('Max texture size', gl1.maxTexture),
    gfx('WebGPU available', Boolean(gpu.available)),
    gfx('WebGPU adapter', [gpu.vendor, gpu.architecture, gpu.description].filter(Boolean)),
    gfx('WebGPU features', gpu.features),
    gfx('Canvas rendering hash', canvas.hash, { limitation: 'SHA-256 of a test drawing. Some privacy browsers add noise so it changes between sessions.' }),
    gfx('Canvas stable within page', canvas.stable),

    aud('AudioContext support', audio.supported),
    aud('Audio processing hash', audio.hash),
    aud('Audio compressor sum', audio.sum),
    aud('Sample rate', audio.sampleRate, { classes: ['browser-dependent', 'os-dependent'] }),
    aud('Output channels', audio.channels, { classes: ['browser-dependent', 'hardware-bound'] }),

    api('Available', apis.present),
    api('Not available', asArray(apis.absent).length ? apis.absent : 'None'),
    ...['Geolocation', 'Permissions', 'WebRTC', 'WebAssembly', 'Web Workers', 'Service Workers', 'Shared Workers', 'IndexedDB', 'Media devices']
      .map((name) => api(name, obj(apis.map)[name])),
    api('Local Storage', store.local), api('Session Storage', store.session), api('IndexedDB writable', store.indexedDb),
    api('Storage quota', gb(store.quota), { exposure: 'Partial', limitation: 'Derived from free disk space; browsers may round it.' }),

    ...Object.entries(perms).map(([k, v]) => perm(k, v)),
    make('browser', 'Media devices', { exposure: 'Partial', limitation: 'Labels and stable IDs are hidden until camera or microphone permission is granted.' })(
      'Device counts', media.audioinput === undefined ? '' : `${media.audioinput} microphone, ${media.videoinput} camera, ${media.audiooutput} output; labels ${media.labelsVisible ? 'visible' : 'hidden'}`),

    make('browser', 'Locale')('Timezone', intl.timeZone, { classes: ['browser-dependent', 'os-dependent', 'simulated-in-environment'] }),
    make('browser', 'Locale')('Locale', intl.locale, { classes: ['browser-dependent', 'user-configurable', 'simulated-in-environment'] }),
    make('browser', 'Locale')('Calendar / numbering', [intl.calendar, intl.numberingSystem])
  ]

  if (data.geolocation) {
    const g = make('browser', 'Geolocation', { exposure: 'Permission', sensitive: true, classes: ['browser-dependent', 'user-configurable', 'simulated-in-environment'], limitation: 'Returned only after you clicked and granted permission.' })
    const p = obj(data.geolocation)
    out.push(g('Latitude', p.latitude), g('Longitude', p.longitude), g('Accuracy (m)', Math.round(p.accuracy)))
  }

  const cv = make('advanced', 'Fingerprinting techniques', { limitation: 'Each result below is one input to a combined fingerprint; none identifies you alone.' })
  out.push(
    cv('Canvas fingerprinting', canvas.hash ? `Observable (hash ${canvas.hash})` : 'Blocked or unavailable'),
    cv('WebGL fingerprinting', gl1.unmaskedRenderer ? 'Observable (unmasked renderer exposed)' : gl1.renderer ? 'Partly observable (masked)' : 'Unavailable'),
    cv('Audio fingerprinting', audio.hash ? `Observable (hash ${audio.hash})` : 'Unavailable'),
    cv('Font fingerprinting', fonts.found ? `${asArray(fonts.found).length} of ${fonts.tested} probe fonts detected` : ''),
    make('advanced', 'Fonts', { classes: ['browser-dependent', 'os-dependent'], limitation: 'Probes a fixed candidate list by text width; not every installed font.' })('Detected fonts', fonts.found),
    make('advanced', 'CSS')('Supported features', css.supported),
    make('advanced', 'CSS')('Unsupported features', asArray(css.unsupported).length ? css.unsupported : 'None'),
    make('advanced', 'CSS', { classes: ['browser-dependent', 'os-dependent', 'user-configurable'] })('Matching media queries', css.media)
  )

  const http = make('advanced', 'HTTP headers', { exposure: 'Public', limitation: 'Captured by the local server over plain HTTP/1.1; a remote HTTPS site may receive a slightly different set.' })
  Object.entries(headers)
    .filter(([k]) => !['host', 'connection', 'referer', 'origin'].includes(k) && !k.startsWith('sec-ch-'))
    .forEach(([k, v]) => out.push(http(k, v)))

  const ch = make('advanced', 'Client Hints', { exposure: 'Browser', limitation: 'Chromium only. High-entropy values are sent only when a site asks for them.' })
  Object.entries(hints).forEach(([k, v]) => out.push(ch(k, Array.isArray(v) ? v : String(v ?? ''))))
  Object.entries(headers).filter(([k]) => k.startsWith('sec-ch-')).forEach(([k, v]) => out.push(ch(`Header ${k}`, v, { exposure: 'Public' })))

  const candidates = asArray<Obj>(rtc.candidates)
  const hidden = candidates.filter((c) => String(c.address).endsWith('.local'))
  const exposedLocal = candidates.filter((c) => c.type === 'host' && !String(c.address).endsWith('.local'))
  const reflexive = candidates.filter((c) => c.type === 'srflx')
  const w = make('advanced', 'WebRTC', { classes: ['browser-dependent', 'network-dependent', 'user-configurable'], limitation: 'ICE candidates gathered by this page. STUN is only contacted when external lookups are enabled.' })
  out.push(
    w('Supported', rtc.supported),
    w('Candidates gathered', candidates.length),
    w('mDNS-masked local candidates', hidden.length),
    w('Local addresses exposed', exposedLocal.map((c) => c.address).join(', ') || 'None', { sensitive: true }),
    w('Public address via STUN', rtc.stun ? reflexive.map((c) => c.address).join(', ') || 'None returned' : 'Not tested (external lookups disabled)', { sensitive: true, exposure: 'Public' })
  )

  const net = make('advanced', 'Protocol', { exposure: 'Server-side' })
  out.push(
    net('Protocol to local audit server', data.protocol, { limitation: 'The loopback server speaks HTTP/1.1 only. Use "Measure TLS / HTTP version" for a remote measurement.' })
  )

  const check = make('advanced', 'Consistency', { exposure: 'Browser', limitation: 'Mismatches can make a browser stand out.' })
  const lang = String(headers['accept-language'] ?? '').split(',')[0]?.split(';')[0] ?? ''
  if (ctx.osTimezone) {
    out.push(check('Browser vs system timezone', intl.timeZone === ctx.osTimezone ? 'Consistent' : `Differs: browser ${intl.timeZone}, system ${ctx.osTimezone}`))
  }
  out.push(
    check('Accept-Language vs navigator.language', !lang ? 'No header' : lang === n.language ? 'Consistent' : `Differs: header ${lang}, script ${n.language}`),
    check('User-Agent header vs script', headers['user-agent'] === n.userAgent ? 'Consistent' : 'Differs'),
    check('Screen vs window', s.innerWidth > s.width ? 'Window is larger than the reported screen' : 'Consistent'),
    check('WebRTC local exposure', exposedLocal.some((c) => isPrivateAddress(c.address)) ? 'A private address is visible to pages' : 'No private address visible')
  )
  return out
}
