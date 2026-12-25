/** Module 1 (hardware) and module 2 (motherboard & system identity). Read-only CIM queries. */
import type { Signal } from '../../shared/types'
import { asArray, gb, group, sig } from './signal'

export const HARDWARE_SCRIPT = `
Add-Type -Namespace Tim -Name Cpu -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint f);'
$features = [ordered]@{ 'MMX'=3; 'SSE'=6; 'SSE2'=10; 'SSE3'=13; 'SSSE3'=36; 'SSE4.1'=37; 'SSE4.2'=38; 'AVX'=39; 'AVX2'=40; 'AVX-512F'=41; 'CMPXCHG16B'=14; 'XSAVE'=17; 'NX/DEP'=12; 'RDRAND'=28; 'RDTSC'=8; 'SLAT'=20; 'Virtualization firmware enabled'=21; 'FastFail'=23 }
$present = @($features.Keys | Where-Object { [Tim.Cpu]::IsProcessorFeaturePresent($features[$_]) })
$gpuKeys = Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' | Where-Object { $_.PSChildName -match '^\\d{4}$' } | ForEach-Object { Get-ItemProperty $_.PSPath }
[ordered]@{
  cpu = Get-CimInstance Win32_Processor | Select-Object Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,Architecture,AddressWidth,MaxClockSpeed,L2CacheSize,L3CacheSize,ProcessorId,Description
  cpuFeatures = $present
  dx = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\DirectX').Version
  computer = Get-CimInstance Win32_ComputerSystem | Select-Object Manufacturer,Model,TotalPhysicalMemory,SystemType,SystemFamily,SystemSKUNumber,PCSystemType,HypervisorPresent
  os = Get-CimInstance Win32_OperatingSystem | Select-Object FreePhysicalMemory
  memory = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Manufacturer,PartNumber,Capacity,Speed,ConfiguredClockSpeed,DeviceLocator,SerialNumber)
  gpu = @(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility,DriverVersion,@{n='DriverDate';e={ if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } }},VideoProcessor,AdapterRAM,PNPDeviceID)
  gpuReg = @($gpuKeys | ForEach-Object { [ordered]@{ name=$_.DriverDesc; vram=$_.'HardwareInformation.qwMemorySize' } })
  disks = @(Get-PhysicalDisk | ForEach-Object { [ordered]@{ name=$_.FriendlyName; manufacturer=$_.Manufacturer; model=$_.Model; media="$($_.MediaType)"; bus="$($_.BusType)"; size=$_.Size; serial=$_.SerialNumber; health="$($_.HealthStatus)"; firmware=$_.FirmwareVersion } })
  volumes = @(Get-Volume | Where-Object DriveLetter | ForEach-Object { [ordered]@{ letter="$($_.DriveLetter)"; fs=$_.FileSystem; size=$_.Size; free=$_.SizeRemaining; type="$($_.DriveType)" } })
  partitions = @(Get-Disk | ForEach-Object { [ordered]@{ number=$_.Number; style="$($_.PartitionStyle)"; partitions=$_.NumberOfPartitions; boot=$_.IsBoot } })
  board = Get-CimInstance Win32_BaseBoard | Select-Object Manufacturer,Product,Version,SerialNumber
  bios = Get-CimInstance Win32_BIOS | Select-Object Manufacturer,SMBIOSBIOSVersion,@{n='ReleaseDate';e={ if ($_.ReleaseDate) { $_.ReleaseDate.ToString('yyyy-MM-dd') } }},SerialNumber
  product = Get-CimInstance Win32_ComputerSystemProduct | Select-Object UUID,IdentifyingNumber,Name,Version
  chassis = @((Get-CimInstance Win32_SystemEnclosure).ChassisTypes)
  battery = @(Get-CimInstance Win32_Battery | Select-Object Name,DesignCapacity)
  audio = @((Get-CimInstance Win32_SoundDevice).Name)
  cameras = @((Get-CimInstance Win32_PnPEntity -Filter "PNPClass='Camera'").Name)
  monitors = @(Get-CimInstance -Namespace root\\wmi -ClassName WmiMonitorID | ForEach-Object { [ordered]@{ maker=(-join [char[]]($_.ManufacturerName | Where-Object {$_})); model=(-join [char[]]($_.UserFriendlyName | Where-Object {$_})) } })
} | ConvertTo-Json -Depth 5 -Compress
`

type Obj = Record<string, any>
const ARCH: Record<number, string> = { 0: 'x86', 5: 'ARM', 9: 'x64 (AMD64)', 12: 'ARM64' }

export function mapHardware(raw: Obj): Signal[] {
  const out: Signal[] = []
  const hw = (grp: string, source: string, limitation: string) =>
    group('hardware', { group: grp, exposure: 'Local apps', classes: ['hardware-bound', 'not-web-accessible'], source, limitation })

  const cpu = asArray<Obj>(raw.cpu)[0] ?? {}
  const c = hw('CPU', 'CIM Win32_Processor', 'Websites cannot read the CPU model; they see only logical processor count and coarse architecture.')
  out.push(
    c('Manufacturer', cpu.Manufacturer),
    c('Model', cpu.Name),
    c('Architecture', ARCH[cpu.Architecture as number] ?? cpu.Architecture, { exposure: 'Partial', classes: ['hardware-bound'] }),
    c('Address width', cpu.AddressWidth ? `${cpu.AddressWidth}-bit` : ''),
    c('Physical cores', cpu.NumberOfCores),
    c('Logical processors', cpu.NumberOfLogicalProcessors, {
      exposure: 'Browser', classes: ['hardware-bound'],
      limitation: 'Exposed to websites as navigator.hardwareConcurrency; some browsers cap or randomise it.'
    }),
    c('Max clock', cpu.MaxClockSpeed ? `${cpu.MaxClockSpeed} MHz` : ''),
    c('L2 / L3 cache', cpu.L3CacheSize ? `${cpu.L2CacheSize} KB / ${cpu.L3CacheSize} KB` : ''),
    c('Features', asArray(raw.cpuFeatures), {
      source: 'kernel32 IsProcessorFeaturePresent', limitation: 'Only features Windows exposes through this API; not the full CPUID flag set.'
    }),
    c('Processor ID (CPUID signature)', cpu.ProcessorId, {
      sensitive: true, limitation: 'Identifies the CPU family/stepping, not an individual chip. Cannot be changed by software.'
    })
  )

  const cs = asArray<Obj>(raw.computer)[0] ?? {}
  const modules = asArray<Obj>(raw.memory)
  const installed = modules.reduce((n, m) => n + (Number(m.Capacity) || 0), 0)
  const free = Number(asArray<Obj>(raw.os)[0]?.FreePhysicalMemory) * 1024
  const r = hw('RAM', 'CIM Win32_PhysicalMemory / Win32_ComputerSystem', 'Websites see only a rounded navigator.deviceMemory value.')
  out.push(
    r('Total physical RAM (usable by Windows)', gb(cs.TotalPhysicalMemory), { exposure: 'Partial', classes: ['hardware-bound'] }),
    r('Available RAM', gb(free), { classes: ['os-dependent', 'not-web-accessible'], limitation: 'Changes continuously; sampled at scan time.' }),
    r('Installed capacity', gb(installed)),
    r('Module count', modules.length || '')
  )
  modules.forEach((m, i) => {
    out.push(
      r(`Module ${i + 1}`, [m.Manufacturer, m.PartNumber?.trim(), gb(m.Capacity), m.ConfiguredClockSpeed && `${m.ConfiguredClockSpeed} MT/s`, m.DeviceLocator]),
      r(`Module ${i + 1} serial`, m.SerialNumber, { sensitive: true })
    )
  })

  const gpuReg = asArray<Obj>(raw.gpuReg)
  asArray<Obj>(raw.gpu).forEach((g, i) => {
    const grp = hw(`GPU ${i + 1}`, 'CIM Win32_VideoController', 'Websites see a WebGL renderer string (often ANGLE-wrapped), not driver details.')
    const vram = gpuReg.find((x) => x.name === g.Name)?.vram
    out.push(
      grp('Manufacturer', g.AdapterCompatibility, { exposure: 'Partial', classes: ['hardware-bound'] }),
      grp('Model', g.Name, { exposure: 'Partial', classes: ['hardware-bound'] }),
      grp('Driver version', g.DriverVersion, { classes: ['os-dependent', 'not-web-accessible'], limitation: 'Changes with driver updates.' }),
      grp('Driver date', g.DriverDate, { classes: ['os-dependent', 'not-web-accessible'] }),
      grp('Video processor', g.VideoProcessor),
      grp('Dedicated memory', gb(Number(vram)), { source: 'Display adapter registry class key', limitation: 'Reported by the driver; integrated GPUs may not publish it.' }),
      grp('PNP device ID', g.PNPDeviceID, { sensitive: true })
    )
  })
  out.push(sig('hardware', {
    group: 'Graphics API', name: 'DirectX runtime', exposure: 'Local apps', classes: ['os-dependent', 'not-web-accessible'],
    source: 'HKLM\\SOFTWARE\\Microsoft\\DirectX', limitation: 'Runtime version only. See the browser audit for WebGL and WebGPU support.'
  }, raw.dx))

  asArray<Obj>(raw.disks).forEach((d, i) => {
    const grp = hw(`Disk ${i + 1}`, 'Get-PhysicalDisk', 'Websites cannot read disk details; they only see an approximate storage quota.')
    out.push(
      grp('Manufacturer', d.manufacturer && d.manufacturer !== 'NVMe' ? d.manufacturer : String(d.name ?? '').match(/\b(WDC?|Samsung|Seagate|Toshiba|Kioxia|Micron|Crucial|Kingston|SanDisk|SK ?hynix|Intel)\b/i)?.[0], {
        limitation: 'NVMe drives often omit a vendor field; the value may be inferred from the model string.'
      }),
      grp('Model', d.model || d.name),
      grp('Type', [d.media, d.bus]),
      grp('Capacity', gb(d.size)),
      grp('Health', d.health, { classes: ['not-web-accessible'] }),
      grp('Firmware version', d.firmware),
      grp('Serial number', d.serial, { sensitive: true, limitation: 'Burned into the drive; this app never attempts to modify it.' })
    )
  })
  const v = group('hardware', { group: 'Filesystem', exposure: 'Local apps', classes: ['os-dependent', 'not-web-accessible'], source: 'Get-Volume / Get-Disk', limitation: 'Volume layout changes when you repartition or format.' })
  asArray<Obj>(raw.volumes).forEach((x) => out.push(v(`Volume ${x.letter}:`, [x.fs, `${gb(x.size)} total`, `${gb(x.free) || '0 GiB'} free`, x.type])))
  asArray<Obj>(raw.partitions).forEach((x) => out.push(v(`Disk ${x.number} layout`, `${x.style}, ${x.partitions} partitions${x.boot ? ', boot disk' : ''}`)))

  const p = hw('Peripherals', 'CIM device classes', 'Websites can enumerate media devices, with labels hidden until permission is granted.')
  asArray<Obj>(raw.monitors).forEach((m, i) => out.push(p(`Display ${i + 1}`, [m.maker, m.model])))
  out.push(
    p('Audio devices', asArray(raw.audio), { exposure: 'Permission', classes: ['hardware-bound'] }),
    p('Cameras', asArray(raw.cameras), { exposure: 'Permission', classes: ['hardware-bound'] }),
    p('Battery', asArray<Obj>(raw.battery).map((b) => b.Name))
  )

  const board = asArray<Obj>(raw.board)[0] ?? {}
  const bios = asArray<Obj>(raw.bios)[0] ?? {}
  const product = asArray<Obj>(raw.product)[0] ?? {}
  const s = (grp: string, source: string) =>
    group('system', { group: grp, exposure: 'Local apps', classes: ['hardware-bound', 'not-web-accessible'], source, limitation: 'Stored in firmware. Not visible to websites; this app does not modify it.' })
  const mb = s('Motherboard', 'CIM Win32_BaseBoard')
  const bi = s('BIOS / UEFI', 'CIM Win32_BIOS')
  const sy = s('System', 'CIM Win32_ComputerSystem / Product')
  out.push(
    mb('Manufacturer', board.Manufacturer),
    mb('Model', board.Product),
    mb('Version', board.Version),
    mb('Serial number', board.SerialNumber, { sensitive: true }),
    bi('Manufacturer', bios.Manufacturer),
    bi('Version', bios.SMBIOSBIOSVersion),
    bi('Release date', bios.ReleaseDate),
    bi('Serial number', bios.SerialNumber, { sensitive: true }),
    sy('Manufacturer', cs.Manufacturer),
    sy('Model', cs.Model, { limitation: 'Not sent to websites; desktop browsers report an empty userAgentData.model on Windows.' }),
    sy('Family', cs.SystemFamily),
    sy('SKU', cs.SystemSKUNumber),
    sy('Type', cs.SystemType),
    sy('Chassis type code', asArray(raw.chassis)),
    sy('Hypervisor present', cs.HypervisorPresent, { classes: ['os-dependent', 'not-web-accessible'] }),
    sy('SMBIOS UUID', product.UUID, { sensitive: true, limitation: 'A stable per-machine identifier. Readable by local programs only.' })
  )
  return out
}
