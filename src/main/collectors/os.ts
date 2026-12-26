/** Module 5 (operating system fingerprint). */
import type { Signal } from '../../shared/types'
import { asArray, group } from './signal'

export const OS_SCRIPT = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Tim -Name Gdi -MemberDefinition @'
[DllImport("user32.dll")] public static extern System.IntPtr GetDC(System.IntPtr h);
[DllImport("user32.dll")] public static extern int ReleaseDC(System.IntPtr h, System.IntPtr dc);
[DllImport("gdi32.dll")] public static extern int GetDeviceCaps(System.IntPtr dc, int i);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
'@
[void][Tim.Gdi]::SetProcessDPIAware()
$dc = [Tim.Gdi]::GetDC([IntPtr]::Zero)
$dpi = [Tim.Gdi]::GetDeviceCaps($dc, 88); $bpp = [Tim.Gdi]::GetDeviceCaps($dc, 12)
[void][Tim.Gdi]::ReleaseDC([IntPtr]::Zero, $dc)
$cv = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
$os = Get-CimInstance Win32_OperatingSystem
$personal = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize'
$access = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Accessibility'
$hc = [System.Windows.Forms.SystemInformation]::HighContrast
$tz = Get-TimeZone
[ordered]@{
  caption = $os.Caption; version = $os.Version; build = $os.BuildNumber; ubr = $cv.UBR
  displayVersion = $cv.DisplayVersion; edition = $cv.EditionID; arch = $os.OSArchitecture
  installDate = if ($os.InstallDate) { $os.InstallDate.ToString('yyyy-MM-dd HH:mm') };
  lastBoot = if ($os.LastBootUpTime) { $os.LastBootUpTime.ToString('yyyy-MM-dd HH:mm') };
  uptimeHours = if ($os.LastBootUpTime) { [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1) };
  productId = $cv.ProductId
  machineGuid = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Cryptography').MachineGuid
  computerName = $env:COMPUTERNAME; userName = $env:USERNAME
  systemLocale = (Get-WinSystemLocale).Name; culture = (Get-Culture).Name; uiCulture = (Get-UICulture).Name
  languages = @((Get-WinUserLanguageList).LanguageTag)
  keyboards = @((Get-WinUserLanguageList).InputMethodTips)
  region = (Get-WinHomeLocation).HomeLocation
  timezone = $tz.Id; utcOffset = $tz.BaseUtcOffset.ToString(); dst = $tz.SupportsDaylightSavingTime
  now = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz')
  dateFormat = (Get-Culture).DateTimeFormat.ShortDatePattern; timeFormat = (Get-Culture).DateTimeFormat.ShortTimePattern
  timeSync = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\W32Time\\Parameters').NtpServer
  screens = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { [ordered]@{ w=$_.Bounds.Width; h=$_.Bounds.Height; primary=$_.Primary; ww=$_.WorkingArea.Width; wh=$_.WorkingArea.Height } })
  dpi = $dpi; bpp = $bpp
  darkApps = ($personal.AppsUseLightTheme -eq 0)
  highContrast = $hc
  textScale = $access.TextScaleFactor
  narratorAutoStart = [bool]((Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Accessibility').Configuration)
  animations = [System.Windows.Forms.SystemInformation]::IsMenuAnimationEnabled
  fonts = @((New-Object System.Drawing.Text.InstalledFontCollection).Families.Name)
} | ConvertTo-Json -Depth 4 -Compress
`

type Obj = Record<string, any>

export function mapOs(raw: Obj): Signal[] {
  const make = (grp: string, over: Partial<Parameters<typeof group>[1]> = {}) =>
    group('os', {
      group: grp, exposure: 'Local apps', classes: ['os-dependent', 'not-web-accessible'],
      source: 'CIM / registry (read-only)', limitation: 'Changes with Windows updates or settings changes.', ...over
    })
  const w = make('Windows')
  const loc = make('Language & region', { source: 'International cmdlets', exposure: 'Browser', classes: ['os-dependent', 'user-configurable', 'simulated-in-environment'], limitation: 'Browsers expose their own language list, usually derived from these settings.' })
  const time = make('Date & time', { source: 'Get-TimeZone / CIM' })
  const disp = make('Display', { source: 'GDI / Windows.Forms', exposure: 'Browser', classes: ['os-dependent', 'user-configurable', 'simulated-in-environment'], limitation: 'Websites see CSS pixels, affected by scaling and window size.' })
  const acc = make('Accessibility', { source: 'HKCU registry / SystemInformation', exposure: 'Partial', classes: ['os-dependent', 'user-configurable'], limitation: 'Some preferences are detectable through CSS media queries.' })
  const scale = raw.dpi ? Math.round((raw.dpi / 96) * 100) : 0
  const fonts = asArray<string>(raw.fonts)

  return [
    w('Edition', raw.caption, { exposure: 'Partial', classes: ['os-dependent'], limitation: 'Websites see only "Windows" and, via Client Hints, a platform version bucket.' }),
    w('Edition ID', raw.edition),
    w('Version', [raw.displayVersion, raw.version]),
    w('Build', raw.ubr !== undefined && raw.ubr !== null ? `${raw.build}.${raw.ubr}` : raw.build, { exposure: 'Partial', classes: ['os-dependent'] }),
    w('Architecture', raw.arch, { exposure: 'Browser', classes: ['os-dependent'] }),
    w('Install date', raw.installDate, { sensitive: true, limitation: 'Reset by reinstall or feature upgrade.' }),
    w('Last boot', raw.lastBoot),
    w('Uptime (hours)', raw.uptimeHours, { limitation: 'With Fast Startup enabled, uptime can span shutdowns.' }),
    w('Product ID', raw.productId, { sensitive: true }),
    w('Machine GUID', raw.machineGuid, { sensitive: true, limitation: 'Installation identifier used by some local software. Not modified by this app.' }),
    w('Computer name', raw.computerName, { sensitive: true, classes: ['os-dependent', 'user-configurable', 'not-web-accessible'] }),
    w('User name', raw.userName, { sensitive: true }),
    loc('System locale', raw.systemLocale),
    loc('Regional format', raw.culture),
    loc('Display language', raw.uiCulture),
    loc('Preferred languages', asArray(raw.languages)),
    loc('Keyboard layouts', asArray(raw.keyboards), { exposure: 'Partial' }),
    loc('Country / region', raw.region, { exposure: 'Partial' }),
    time('Timezone', raw.timezone, { exposure: 'Browser', classes: ['os-dependent', 'user-configurable', 'simulated-in-environment'], limitation: 'Websites read the IANA zone through Intl.' }),
    time('UTC offset', raw.utcOffset, { exposure: 'Browser', classes: ['os-dependent'] }),
    time('Observes daylight saving', raw.dst),
    time('Local date and time', raw.now, { exposure: 'Browser', classes: ['os-dependent'] }),
    time('Short date format', raw.dateFormat, { exposure: 'Browser', classes: ['os-dependent', 'user-configurable'] }),
    time('Short time format', raw.timeFormat, { exposure: 'Browser', classes: ['os-dependent', 'user-configurable'] }),
    time('NTP server', raw.timeSync, { classes: ['os-dependent', 'user-configurable', 'not-web-accessible'] }),
    ...asArray<Obj>(raw.screens).flatMap((s, i) => [
      disp(`Screen ${i + 1} resolution`, `${s.w}x${s.h}${s.primary ? ' (primary)' : ''}`),
      disp(`Screen ${i + 1} work area`, `${s.ww}x${s.wh}`)
    ]),
    disp('Scaling', scale ? `${scale}%` : '', { limitation: 'System DPI of the primary display at sign-in.' }),
    disp('Color depth', raw.bpp ? `${raw.bpp}-bit` : ''),
    acc('Apps use dark mode', raw.darkApps),
    acc('High contrast', raw.highContrast),
    acc('Text size', raw.textScale ? `${raw.textScale}%` : '100% (default)'),
    acc('Menu animations', raw.animations),
    acc('Assistive technology configured', raw.narratorAutoStart, { exposure: 'None', sensitive: true }),
    make('Fonts', { source: 'System.Drawing InstalledFontCollection', exposure: 'Partial', classes: ['os-dependent', 'user-configurable'], limitation: 'Websites cannot list fonts but can probe for specific ones by measuring text.' })('Installed font families', fonts.length || ''),
    make('Fonts', { source: 'System.Drawing InstalledFontCollection', exposure: 'Partial', classes: ['os-dependent'] })('Font list', fonts)
  ]
}
