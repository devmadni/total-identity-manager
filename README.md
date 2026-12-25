# Total Identity Manager

A Windows desktop app that shows what your device and browser reveal about you, lets you manage privacy settings, and keeps separate browser environments for testing.

Everything is stored on your own computer. Services on the internet are contacted only if you turn that on.

> **Project status: partly tested.** The type check, production build and 17 unit tests pass. The browser isolation, integration and end-to-end tests have not completed, and the app has not been launched. See [First run checklist](#first-run-checklist).

## New Clean Profile

**Dashboard → + New Clean Profile** creates an empty browser profile with its own folder and downloads directory, checks that it holds no browsing data, and offers **Launch browser**. Each profile can be launched, closed, renamed, reset (by data type), deleted, or duplicated as settings only. Cookies and site permissions can be removed one by one while the profile is closed. **Run privacy test** shows actual and simulated values side by side.

A clean profile has no saved data. Websites can still see your IP address and hardware-based signals. Edge tracking prevention cannot be set per profile by this app.

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Using the app](#using-the-app)
- [Signal classification](#signal-classification)
- [Browser environments](#browser-environments)
- [Reports and comparison](#reports-and-comparison)
- [Privacy and security](#privacy-and-security)
- [Architecture](#architecture)
- [Testing](#testing)
- [First run checklist](#first-run-checklist)
- [Troubleshooting](#troubleshooting)
- [Known limitations](#known-limitations)

## Features

| Area | What it covers |
|---|---|
| Hardware | CPU and CPU features, RAM and memory modules, GPU and driver, disks, volumes, displays, audio devices, cameras, battery |
| System identity | Motherboard, BIOS, system model, SMBIOS UUID |
| Operating system | Windows edition and build, installation identifiers, language, timezone, display scaling, accessibility settings, fonts, uptime |
| Network | Adapters, MAC and IP addresses, DNS, DHCP, gateway, default routes, proxy and VPN status |
| Wi-Fi and location | SSID, signal, radio capabilities, location permission, device location, IP-based estimate |
| Browser | Navigator, screen, WebGL, WebGPU, canvas, audio, APIs, permissions, storage, media devices |
| Advanced | Fonts, CSS features, HTTP headers, Client Hints, WebRTC, TLS and HTTP version, consistency checks |
| Management | Privacy status, isolated environments, snapshots, comparison, reports, activity log |

Each signal is shown with its **actual value**, **exposure**, **classification**, **source** and **limitation**. A value that cannot be read is marked as unavailable. It is never filled in with a guess.

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.13 or newer
- Google Chrome or Microsoft Edge (the integration tests need Chrome)
- Internet connection for the first installation
- Administrator rights are not needed by the app

## Installation

If you are moving the project from another computer, copy the folder **without** `node_modules` and `out`.

Open PowerShell in the project folder and install the dependencies. This also downloads the Electron runtime.

```powershell
npm install
```

Start the app in development mode:

```powershell
npm run dev
```

Or build it and run the built version:

```powershell
npm run build
```

```powershell
npm start
```

No installer is produced. The app runs from the project folder.

## Using the app

1. Open **Dashboard** and select **Scan this computer**.
2. Open **Browser Fingerprint**, choose a browser to audit, and select **Run browser audit**. A browser window opens on a local page.
3. Click any signal name to see where the value came from and what its limits are.
4. Sensitive values stay hidden until you tick **Reveal sensitive values**.

| Page | Purpose |
|---|---|
| Dashboard | Summaries, charts, privacy status, last audit date |
| Hardware Fingerprint | CPU, RAM, GPU, storage, peripherals |
| System Identity | Motherboard, BIOS, Windows installation, locale |
| Network Identity | Adapters, local addresses, optional public IP lookup |
| Wi-Fi & Location | Wi-Fi details, device location, IP-based estimate |
| Browser Fingerprint | What a web page can read |
| Advanced Fingerprint | Rendering hashes, headers, WebRTC, TLS measurement |
| Privacy Manager | Windows permissions, proxy, VPN, DNS |
| Environment Manager | Create, launch, configure, reset and delete environments |
| Fingerprint Comparison | Save snapshots and compare two of them |
| Audit Reports | Export JSON, PDF or CSV |
| Activity Logs | Searchable history of actions and errors |
| Settings | External lookups and export redaction |

### Which browser to audit

| Choice | What you learn |
|---|---|
| Temporary profile (default settings) | A new profile with this app's default privacy settings, removed afterwards |
| An environment | The effect of that environment's settings |
| My default browser | Your everyday browser's fingerprint. The app only opens a local page in it |

## Signal classification

| Classification | Meaning |
|---|---|
| Hardware-bound | Tied to the physical device. This app cannot change it |
| OS dependent | Changes with Windows settings or updates |
| Network dependent | Changes with your network, VPN or proxy |
| Browser dependent | Differs between browsers, versions or profiles |
| Configurable | Has a documented privacy setting |
| Simulated in test environment | Can be overridden inside one test environment |
| Not accessible to websites | Visible to installed programs, not to web pages |

| Exposure | Who can see it |
|---|---|
| Public | Any server you connect to |
| Browser | Any web page, without asking |
| Partial | Web pages see a shortened or masked form |
| Permission | Web pages, only after you allow it |
| Server-side | Only the server end of a connection can measure it |
| Local apps | Installed programs, not web pages |
| None | Not collected or not observable |

## Browser environments

Each environment has its own profile folder, so cookies, cache, local storage, IndexedDB, service workers, history and permissions are kept apart.

| Setting | Default |
|---|---|
| Browser | Chrome |
| Block third-party cookies | On |
| Clear on exit (choose data types) | Nothing |
| Turn off Chrome ad tracking APIs | On |
| Send Do Not Track | Off |
| WebRTC IP handling | Default public interface only |
| Location, camera, microphone, notification requests | Ask |
| Secure DNS | Automatic |
| Proxy | None |
| Simulation (locale, timezone, viewport, color scheme, User-Agent, location) | None |

- Settings apply at the next launch.
- **Switch to** opens a window in an environment that is already running.
- **Reset** and **Delete** ask for confirmation, permanently remove browser data, and require the environment to be closed.
- A simulation field or a proxy password makes the environment run under Playwright automation. Websites can detect this.

## Reports and comparison

To compare before and after a change:

1. Scan or audit, then save a snapshot under **Fingerprint Comparison**.
2. Change a setting.
3. Scan or audit again and save a second snapshot.
4. Compare the two. Values that change by themselves, such as uptime and free memory, are ignored.

Snapshots contain signals only. A settings change appears when it alters a signal, for example Do Not Track or a permission state in an environment audit. Windows app permissions and environment settings are not stored in snapshots.

| Format | Contents |
|---|---|
| JSON | Inventory, summary counts, snapshot list, audit history, comparison of oldest and newest snapshot |
| PDF | Summary, signal tables, sources and limitations, comparison, audit history |
| CSV | Inventory only |

Sensitive values are replaced with `[redacted]` unless you turn redaction off in **Settings**. Check a report before sharing it: activity log details, such as file paths, are included in JSON and PDF.

## Privacy and security

**External services.** Off by default. When **Allow external lookups** is on, these may be contacted by actions you start:

| Service | Used for |
|---|---|
| api.ipify.org, api6.ipify.org | Public IPv4 and IPv6 |
| ipwho.is | IP-based location estimate |
| cloudflare.com | HTTP and TLS version |
| tls.peet.ws | TLS and HTTP/2 fingerprints |
| stun.l.google.com | WebRTC public address during audits |

Each of these sees your IP address.

**Local storage.** Data is kept in `%APPDATA%\total-identity-manager`.

| Data | Encrypted with Windows data protection |
|---|---|
| Current inventory, snapshots, app settings, proxy passwords | Yes |
| Activity log, environment names and settings | No |
| Browser profile folders | Managed by Chrome or Edge |

**App hardening.** The interface is sandboxed with context isolation and no Node.js access. It can call only a fixed list of methods, and only from the app's own page. The browser audit server listens on `127.0.0.1` with a random token.

**Changes to your computer.** Scans are read-only. The app does not edit firmware, hardware identifiers, Windows privacy settings or your everyday browser profile. It can connect or disconnect a saved Windows VPN profile after you confirm.

## Architecture

Built with Electron, React, TypeScript, Node.js, SQLite (`node:sqlite`), Playwright, Tailwind CSS and Windows PowerShell.

```mermaid
flowchart LR
  UI[React interface] -->|fixed IPC methods| Main[Electron main process]
  Main --> Core[Core service]
  Core --> PS[PowerShell collectors]
  Core --> Audit[Local audit server]
  Core --> Env[Environment manager]
  Core --> DB[(SQLite)]
  Env --> Browser[Chrome or Edge]
  Browser --> Audit
```

```
src/
  shared/types.ts     Signals, classifications, IPC contract
  main/
    index.ts          Window, IPC, confirmations, export
    core.ts           Service layer, independent of Electron
    collectors/       PowerShell queries and mappers
    audit/            Local server, audit page, mapping
    env/              Environment profiles and settings
    privacy.ts        Windows privacy status, Settings links, VPN
    external.ts       Opt-in remote measurements
    report.ts         Comparison, JSON, CSV, PDF content
    store/db.ts       SQLite storage
  preload/            API bridge
  renderer/           React interface
tests/
  unit/  integration/  e2e/
```

## Testing

| Command | What it checks |
|---|---|
| `npm run typecheck` | TypeScript types |
| `npm test` | Mappers, validation, storage, reports, audit server |
| `npm run test:integration` | Real scan, headless Chrome, privacy preferences, environment separation |
| `npm run test:e2e` | The built app. Run `npm run build` first |

The integration and end-to-end tests read the real computer they run on. Run them only on a computer you intend to inspect.

## First run checklist

- [ ] `npm install` finishes without errors
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes
- [ ] `npm run test:integration` passes
- [ ] `npm run build` and `npm run test:e2e` pass
- [ ] `npm run dev` opens the app
- [ ] A scan fills the Hardware, System and Network pages
- [ ] A browser audit returns results for Chrome or Edge
- [ ] Two environments do not share cookies
- [ ] A PDF report opens correctly

## Troubleshooting

| Problem | What to try |
|---|---|
| `Cannot read properties of null (reading 'edgesOut')` during install | Keep the `.npmrc` file that ships with the project |
| Electron is missing or fails to start | Run `node node_modules/electron/install.js` |
| `'PRIVACY' is not recognized` | The folder name contains `&`. Use the `npm run` scripts, which call Node directly, or rename the folder |
| Wi-Fi details say permission required | Allow location access in Windows Settings, then scan again |
| Browser audit times out | Check that the browser window opened and was not closed early |
| Public IP or TLS buttons refuse | Turn on **Allow external lookups** in Settings |
| An environment cannot be reset or deleted | Close all of its browser windows first |

## Known limitations

- Privacy and simulation settings change what software and websites see. They do not change hardware identity.
- TPM keys, firmware secure variables and CPU serial numbers are not collected.
- Browser tracking protection is limited to third-party cookie blocking and Do Not Track.
- Windows permissions, DNS and system proxy are changed by you in Windows Settings.
- VPN control works only with saved Windows VPN profiles. Detection of other VPN clients relies on adapter names.
- A proxy with a password works only for launches made from the app.
- Wi-Fi details come from `netsh`, whose labels are translated on non-English Windows.
- TLS, HTTP/2 and HTTP/3 can only be measured by the remote services listed above.
- Whether Chrome and Edge honour every profile preference has not been confirmed.
