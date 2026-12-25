/**
 * The audit page served on 127.0.0.1. It runs inside the browser being audited and
 * posts what an ordinary website could observe back to the local server.
 */
const SCRIPT = String.raw`
const qs = new URLSearchParams(location.search)
const out = {}
const note = (t) => { document.getElementById('log').textContent = t }
const safe = async (fn, ms = 6000) => {
  try {
    return await Promise.race([Promise.resolve().then(fn), new Promise((r) => setTimeout(() => r('Timed out'), ms))])
  } catch (e) { return 'Error: ' + (e && e.name || e) }
}
const hash = async (data) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  const d = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

function navigatorInfo() {
  const n = navigator
  return {
    userAgent: n.userAgent, platform: n.platform, languages: n.languages, language: n.language, vendor: n.vendor,
    hardwareConcurrency: n.hardwareConcurrency, deviceMemory: n.deviceMemory, cookieEnabled: n.cookieEnabled,
    onLine: n.onLine, maxTouchPoints: n.maxTouchPoints, doNotTrack: n.doNotTrack, webdriver: n.webdriver,
    pdfViewer: n.pdfViewerEnabled, plugins: Array.from(n.plugins || []).map((p) => p.name),
    gpc: n.globalPrivacyControl,
    connection: n.connection ? { effectiveType: n.connection.effectiveType, rtt: n.connection.rtt, downlink: n.connection.downlink } : null
  }
}

async function clientHints() {
  const d = navigator.userAgentData
  if (!d) return null
  const high = await d.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'fullVersionList', 'wow64'])
  return {
    brands: d.brands.map((b) => b.brand + ' ' + b.version), mobile: d.mobile, platform: d.platform,
    architecture: high.architecture, bitness: high.bitness, model: high.model, platformVersion: high.platformVersion,
    fullVersionList: (high.fullVersionList || []).map((b) => b.brand + ' ' + b.version), wow64: high.wow64
  }
}

function webgl() {
  const result = {}
  for (const kind of ['webgl', 'webgl2']) {
    const gl = document.createElement('canvas').getContext(kind)
    if (!gl) { result[kind] = null; continue }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    result[kind] = {
      vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER), version: gl.getParameter(gl.VERSION),
      shading: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
      unmaskedVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
      unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
      extensions: gl.getSupportedExtensions(), maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxViewport: Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS))
    }
  }
  return result
}

async function webgpu() {
  if (!navigator.gpu) return { available: false }
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) return { available: false, reason: 'No adapter returned' }
  const i = adapter.info || {}
  return {
    available: true, vendor: i.vendor, architecture: i.architecture, device: i.device, description: i.description,
    features: Array.from(adapter.features), maxTexture2D: adapter.limits.maxTextureDimension2D,
    maxBufferSize: adapter.limits.maxBufferSize
  }
}

function drawCanvas() {
  const c = document.createElement('canvas'); c.width = 280; c.height = 60
  const x = c.getContext('2d')
  x.textBaseline = 'top'; x.font = '16px Arial'; x.fillStyle = '#f60'; x.fillRect(100, 5, 80, 30)
  x.fillStyle = '#069'; x.fillText('Total Identity Manager \u{1F510} 0O1l', 4, 10)
  x.fillStyle = 'rgba(102,204,0,0.7)'; x.fillText('Total Identity Manager \u{1F510} 0O1l', 6, 14)
  x.beginPath(); x.arc(230, 30, 22, 0, Math.PI * 2); x.stroke()
  return c.toDataURL()
}
async function canvas() {
  const a = drawCanvas(), b = drawCanvas()
  return { hash: await hash(a), stable: a === b }
}

async function audio() {
  const Ctx = window.OfflineAudioContext
  if (!Ctx) return { supported: false }
  const ctx = new Ctx(1, 44100, 44100)
  const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = 10000
  const comp = ctx.createDynamicsCompressor()
  osc.connect(comp); comp.connect(ctx.destination); osc.start(0)
  const data = (await ctx.startRendering()).getChannelData(0).slice(4500, 5000)
  let sum = 0; for (const v of data) sum += Math.abs(v)
  const live = window.AudioContext ? new AudioContext() : null
  const info = live ? { sampleRate: live.sampleRate, baseLatency: live.baseLatency, channels: live.destination.maxChannelCount } : {}
  if (live) live.close()
  return { supported: true, hash: await hash(data.buffer), sum: sum.toFixed(8), ...info }
}

function fonts() {
  const list = ['Arial','Arial Black','Bahnschrift','Calibri','Cambria','Candara','Cascadia Code','Comic Sans MS','Consolas','Constantia','Corbel','Courier New','Ebrima','Franklin Gothic Medium','Gabriola','Gadugi','Georgia','Impact','Ink Free','Lucida Console','Malgun Gothic','Microsoft Sans Serif','MS Gothic','Palatino Linotype','Segoe Print','Segoe Script','Segoe UI','Segoe UI Emoji','SimSun','Sylfaen','Tahoma','Times New Roman','Trebuchet MS','Verdana','Yu Gothic','Helvetica','Ubuntu','Roboto','Fira Code','JetBrains Mono','Source Code Pro','Open Sans','Noto Sans','Inter','Century Gothic','Garamond','Book Antiqua','Rockwell','Wingdings','Jameel Noori Nastaleeq','Urdu Typesetting','Arabic Typesetting','Nirmala UI','Leelawadee UI']
  const ctx = document.createElement('canvas').getContext('2d')
  const text = 'mmmmmmmmmmlliWW@# 0123'
  const bases = ['monospace', 'serif', 'sans-serif']
  const width = (f) => { ctx.font = '72px ' + f; return ctx.measureText(text).width }
  const baseline = bases.map(width)
  const found = list.filter((f) => bases.some((b, i) => width('"' + f + '",' + b) !== baseline[i]))
  return { tested: list.length, found }
}

function css() {
  const supports = {
    'grid': 'display:grid', 'subgrid': 'grid-template-columns:subgrid', ':has()': 'selector(:has(a))',
    'container queries': 'container-type:inline-size', 'backdrop-filter': 'backdrop-filter:blur(1px)',
    'color-mix()': 'color:color-mix(in srgb,red,blue)', 'oklch()': 'color:oklch(50% 0.1 100)',
    'view transitions': 'view-transition-name:a', 'anchor positioning': 'anchor-name:--a', 'scroll timeline': 'animation-timeline:scroll()'
  }
  const media = ['(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)', '(prefers-contrast: more)',
    '(forced-colors: active)', '(inverted-colors: inverted)', '(prefers-reduced-transparency: reduce)',
    '(pointer: fine)', '(hover: hover)', '(color-gamut: p3)', '(color-gamut: srgb)', '(dynamic-range: high)']
  return {
    supported: Object.keys(supports).filter((k) => CSS.supports(supports[k].startsWith('selector') ? supports[k] : '(' + supports[k] + ')')),
    unsupported: Object.keys(supports).filter((k) => !CSS.supports(supports[k].startsWith('selector') ? supports[k] : '(' + supports[k] + ')')),
    media: media.filter((m) => matchMedia(m).matches)
  }
}

function apis() {
  const has = {
    Geolocation: 'geolocation' in navigator, Permissions: 'permissions' in navigator, WebRTC: 'RTCPeerConnection' in window,
    WebAssembly: typeof WebAssembly === 'object', 'Web Workers': 'Worker' in window, 'Service Workers': 'serviceWorker' in navigator,
    'Shared Workers': 'SharedWorker' in window, IndexedDB: 'indexedDB' in window, 'Media devices': !!navigator.mediaDevices,
    'Cache Storage': 'caches' in window, WebSocket: 'WebSocket' in window, WebTransport: 'WebTransport' in window,
    Bluetooth: 'bluetooth' in navigator, USB: 'usb' in navigator, Serial: 'serial' in navigator, HID: 'hid' in navigator,
    Clipboard: 'clipboard' in navigator, Battery: 'getBattery' in navigator, 'Credential Management': 'credentials' in navigator,
    'Payment Request': 'PaymentRequest' in window, 'Idle Detection': 'IdleDetector' in window, 'Window Management': 'getScreenDetails' in window,
    'Local Font Access': 'queryLocalFonts' in window, 'SharedArrayBuffer': typeof SharedArrayBuffer === 'function'
  }
  return { present: Object.keys(has).filter((k) => has[k]), absent: Object.keys(has).filter((k) => !has[k]), map: has }
}

async function storage() {
  const test = (s) => { try { s.setItem('tim', '1'); s.removeItem('tim'); return true } catch { return false } }
  const idb = await new Promise((r) => {
    const q = indexedDB.open('tim-probe'); q.onsuccess = () => { q.result.close(); indexedDB.deleteDatabase('tim-probe'); r(true) }; q.onerror = () => r(false)
  })
  const est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : {}
  return { local: test(localStorage), session: test(sessionStorage), indexedDb: idb, quota: est.quota }
}

async function permissions() {
  const names = ['geolocation', 'notifications', 'camera', 'microphone', 'clipboard-read', 'persistent-storage', 'midi', 'local-fonts', 'window-management']
  const result = {}
  for (const name of names) result[name] = await safe(async () => (await navigator.permissions.query({ name })).state)
  return result
}

async function media() {
  if (!navigator.mediaDevices) return null
  const d = await navigator.mediaDevices.enumerateDevices()
  const count = (k) => d.filter((x) => x.kind === k).length
  return { audioinput: count('audioinput'), videoinput: count('videoinput'), audiooutput: count('audiooutput'), labelsVisible: d.some((x) => x.label) }
}

function webrtc(useStun) {
  return new Promise((resolve) => {
    if (!window.RTCPeerConnection) return resolve({ supported: false })
    const pc = new RTCPeerConnection({ iceServers: useStun ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] })
    const found = []
    const done = () => { pc.close(); resolve({ supported: true, stun: useStun, candidates: found }) }
    pc.onicecandidate = (e) => {
      if (!e.candidate) return done()
      const p = e.candidate.candidate.split(' ')
      found.push({ type: p[7], protocol: p[2], address: p[4] })
    }
    pc.createDataChannel('probe')
    pc.createOffer().then((o) => pc.setLocalDescription(o))
    setTimeout(done, 4000)
  })
}

async function run() {
  note('Collecting browser signals...')
  const i = Intl.DateTimeFormat().resolvedOptions()
  out.navigator = await safe(navigatorInfo)
  out.clientHints = await safe(clientHints)
  out.screen = { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth, pixelDepth: screen.pixelDepth, dpr: devicePixelRatio, innerWidth, innerHeight, orientation: screen.orientation && screen.orientation.type }
  out.intl = { timeZone: i.timeZone, locale: i.locale, calendar: i.calendar, numberingSystem: i.numberingSystem, offsetMinutes: -new Date().getTimezoneOffset() }
  out.webgl = await safe(webgl)
  out.webgpu = await safe(webgpu)
  out.canvas = await safe(canvas)
  out.audio = await safe(audio)
  out.fonts = await safe(fonts)
  out.css = await safe(css)
  out.apis = await safe(apis)
  out.storage = await safe(storage)
  out.permissions = await safe(permissions, 20000)
  out.media = await safe(media)
  out.webrtc = await safe(() => webrtc(qs.get('stun') === '1'), 8000)
  const nav = performance.getEntriesByType('navigation')[0]
  out.protocol = nav ? nav.nextHopProtocol : ''
  await show()
  await send()
  note('Done. Results were sent to Total Identity Manager on this computer. You can close this tab.')
  document.getElementById('geo').hidden = false
}

async function show() {
  const meta = await (await fetch('/meta?token=' + encodeURIComponent(qs.get('token')))).json()
  const n = out.navigator || {}, s = out.screen || {}, gl = (out.webgl && (out.webgl.webgl || out.webgl.webgl2)) || {}
  const rtc = (out.webrtc && out.webrtc.candidates) || []
  const exposed = rtc.filter((c) => !String(c.address).endsWith('.local')).map((c) => c.address)
  const rows = [
    ['User-Agent', n.userAgent], ['Platform', n.platform], ['Screen resolution', s.width + 'x' + s.height],
    ['Timezone', out.intl.timeZone], ['Language', n.language], ['Hardware concurrency', n.hardwareConcurrency],
    ['Device memory (GB)', n.deviceMemory], ['WebGL', (gl.unmaskedRenderer || gl.renderer || 'Unavailable')],
    ['Canvas', out.canvas && out.canvas.hash ? 'hash ' + out.canvas.hash : 'Unavailable'],
    ['AudioContext', out.audio && out.audio.supported ? 'Available' : 'Unavailable'],
    ['WebRTC exposure', exposed.length ? exposed.join(', ') : 'No address exposed'],
    ['Geolocation permission', out.permissions && out.permissions.geolocation]
  ]
  const table = document.getElementById('results')
  const add = (cells, tag) => {
    const tr = table.insertRow()
    for (const value of cells) { const c = document.createElement(tag); c.textContent = value === undefined ? 'Not exposed' : String(value); tr.appendChild(c) }
  }
  add(['Signal', 'Actual', 'Simulated by profile'], 'th')
  for (const [name, value] of rows) {
    const real = meta.simulated[name]
    add(real === undefined ? [name, value, '-'] : [name, real, value], 'td')
  }
}

async function send() {
  await fetch('/result?token=' + encodeURIComponent(qs.get('token')), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(out) })
}

document.getElementById('geo').addEventListener('click', () => {
  navigator.geolocation.getCurrentPosition(async (p) => {
    out.geolocation = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }
    await send(); note('Location added to the audit.')
  }, (e) => note('Location not shared: ' + e.message), { timeout: 15000 })
})
run().catch((e) => note('Audit failed: ' + e))
`

export const AUDIT_SCRIPT = SCRIPT

export const AUDIT_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Total Identity Manager - Browser audit</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{background:#0b1020;color:#e5e7eb;font:15px system-ui;padding:40px;max-width:880px;margin:auto}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #334155;padding:4px 8px;text-align:left;overflow-wrap:anywhere;vertical-align:top}button{background:#2563eb;color:#fff;border:0;border-radius:8px;padding:10px 16px;cursor:pointer}</style>
</head><body><h1>Browser fingerprint audit</h1>
<p>This page is served only from your own computer (127.0.0.1). It reads what any website could read and sends it to the desktop app.</p>
<p id="log">Starting...</p>
<table id="results"></table>
<button id="geo" hidden>Also share this browser's location with the audit</button>
<script src="/audit.js"></script></body></html>`
