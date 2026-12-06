import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { promisify } from 'node:util';
import type { GPUDevice, HardwareProfile, MetricSource } from '../contracts';
import { ollamaVersion } from './ollama';

const execFileAsync = promisify(execFile);

export interface RawWindowsGpuEntry {
  name?: string | null;
  compatibility?: string | null;
  driverVersion?: string | null;
  pnpDeviceId?: string | null;
  adapterRam?: number | null;
  qwMemorySize?: number | null;
  sharedSystemMemory?: number | null;
}

export interface RawHardwareProbeResult {
  cpuModel?: string | null;
  physicalCores?: number | null;
  gpus?: RawWindowsGpuEntry[];
  notes?: string[];
  failed?: boolean;
}

export type HardwareProbe = (signal?: AbortSignal) => Promise<RawHardwareProbeResult>;

const virtualAdapterPattern = /\b(microsoft basic display|remote display|rdp|vnc|virtual|parsec|citrix|hyper-v|vmware|vbox|mirror driver|indirect display)\b/iu;

export function classifyGpuVendor(name: string, compatibility?: string | null): GPUDevice['vendor'] {
  const combined = `${name} ${compatibility ?? ''}`.toLowerCase();
  if (/\b(nvidia|geforce|rtx|gtx|quadro|tesla)\b/u.test(combined)) return 'nvidia';
  if (/\b(amd|radeon|advanced micro devices|ati)\b/u.test(combined)) return 'amd';
  if (/\b(intel|arc|uhd|iris|hd graphics)\b/u.test(combined)) return 'intel';
  if (/\b(apple|m1|m2|m3|m4)\b/u.test(combined)) return 'apple';
  return combined.trim() ? 'other' : 'unknown';
}

export function classifyGpuKind(name: string, vendor: GPUDevice['vendor'], dedicatedBytes: number | null): GPUDevice['kind'] {
  const lower = name.toLowerCase();
  if (/\b(rtx|gtx|quadro|tesla|arc a\d+|arc b\d+|rx \d+|radeon pro|radeon rx)\b/u.test(lower)) return 'discrete';
  if (/\b(radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|uhd graphics|iris|hd graphics|integrated|apu)\b/u.test(lower)) return 'integrated';
  if (vendor === 'nvidia' && (dedicatedBytes === null || dedicatedBytes >= 1024 * 1024 * 1024)) return 'discrete';
  if (dedicatedBytes !== null && dedicatedBytes >= 4 * 1024 * 1024 * 1024) return 'discrete';
  if (dedicatedBytes !== null && dedicatedBytes > 0 && dedicatedBytes <= 2 * 1024 * 1024 * 1024 && vendor === 'intel') return 'integrated';
  return 'unknown';
}

export function resolveBackendHint(vendor: GPUDevice['vendor'], kind: GPUDevice['kind'], currentPlatform = platform()): GPUDevice['backendHint'] {
  if (vendor === 'nvidia') return 'cuda';
  if (vendor === 'amd') return currentPlatform === 'linux' ? 'rocm' : kind === 'discrete' ? 'vulkan' : 'directml';
  if (vendor === 'intel') return 'vulkan';
  if (vendor === 'apple') return 'metal';
  return 'unknown';
}

export function parseWindowsGpuEntries(entries: RawWindowsGpuEntry[]): { gpus: GPUDevice[]; notes: string[]; status: MetricSource } {
  const gpus: GPUDevice[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < entries.length; i++) {
    const raw = entries[i];
    const name = (raw.name ?? '').trim();
    if (!name || virtualAdapterPattern.test(name)) continue;
    const dedupeKey = `${name.toLowerCase()}::${(raw.pnpDeviceId ?? '').toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const vendor = classifyGpuVendor(name, raw.compatibility);
    const qw = typeof raw.qwMemorySize === 'number' && Number.isFinite(raw.qwMemorySize) && raw.qwMemorySize > 0 ? Math.floor(raw.qwMemorySize) : null;
    const wmi = typeof raw.adapterRam === 'number' && Number.isFinite(raw.adapterRam) && raw.adapterRam > 0 ? Math.floor(raw.adapterRam) : null;
    const shared = typeof raw.sharedSystemMemory === 'number' && Number.isFinite(raw.sharedSystemMemory) && raw.sharedSystemMemory >= 0 ? Math.floor(raw.sharedSystemMemory) : null;

    let vramDedicatedBytes: number | null = null;
    let vramSource: MetricSource = 'unknown';

    if (qw !== null) {
      vramDedicatedBytes = qw;
      vramSource = 'measured';
    } else if (wmi !== null && wmi < 4290000000) {
      vramDedicatedBytes = wmi;
      vramSource = 'measured';
    } else if (wmi !== null) {
      notes.push(`Для GPU "${name}" WMI повернув 32-бітний ліміт AdapterRAM (~4 ГБ) без 64-бітного qwMemorySize; точний обсяг VRAM позначено як невідомий.`);
    }

    const kind = classifyGpuKind(name, vendor, vramDedicatedBytes);
    gpus.push({
      id: `gpu-${gpus.length}-${name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').slice(0, 32)}`,
      name,
      vendor,
      kind,
      vramDedicatedBytes,
      vramSharedBytes: shared,
      vramSource,
      driverVersion: raw.driverVersion?.trim() || null,
      backendHint: resolveBackendHint(vendor, kind),
    });
  }

  let status: MetricSource = 'unavailable';
  if (gpus.length > 0) {
    status = gpus.some(gpu => gpu.vramSource === 'measured')
      ? 'measured'
      : gpus.some(gpu => gpu.vramSource === 'estimated')
        ? 'estimated'
        : 'unknown';
  }
  return { gpus, notes, status };
}

export function selectPrimaryGpu(gpus: GPUDevice[]): GPUDevice | null {
  if (!gpus.length) return null;
  const rank = (gpu: GPUDevice) => {
    const discreteScore = gpu.kind === 'discrete' ? 1_000_000_000_000 : gpu.kind === 'unknown' ? 100_000_000_000 : 0;
    const vramScore = gpu.vramDedicatedBytes ?? 0;
    const vendorScore = gpu.vendor === 'nvidia' ? 30 : gpu.vendor === 'amd' ? 20 : gpu.vendor === 'intel' ? 10 : 0;
    return discreteScore + vramScore + vendorScore;
  };
  return [...gpus].sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

export function computeHardwareFingerprint(input: {
  osPlatform: string;
  arch: string;
  cpuModel: string;
  cpuCoresLogical: number;
  totalRamBytes: number;
  gpus: GPUDevice[];
}): string {
  const ramGb = Math.round(input.totalRamBytes / (1024 * 1024 * 1024));
  const gpuSignature = input.gpus
    .map(g => `${g.vendor}:${g.kind}:${g.name}:${g.vramDedicatedBytes ?? 'unknown'}`)
    .sort()
    .join('|');
  const raw = `${input.osPlatform}|${input.arch}|${input.cpuModel}|${input.cpuCoresLogical}|${ramGb}G|${gpuSignature}`;
  return 'hw:' + createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

async function defaultWindowsProbe(signal?: AbortSignal): Promise<RawHardwareProbeResult> {
  if (platform() !== 'win32') {
    return { gpus: [], notes: ['Розширене опитування реєстру GPU доступне лише на Windows; використано базову інформацію ОС.'] };
  }
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
$proc = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, NumberOfCores
$regAdapters = Get-ItemProperty 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' | ForEach-Object {
  $qw = $_.'HardwareInformation.qwMemorySize'
  if ($qw -is [byte[]]) { $qw = [BitConverter]::ToUInt64($qw, 0) }
  [PSCustomObject]@{
    Desc = $_.DriverDesc
    MatchId = $_.MatchingDeviceId
    Qw = if ($null -ne $qw) { [double]$qw } else { $null }
  }
}
$ctrls = Get-CimInstance Win32_VideoController | ForEach-Object {
  $name = $_.Name
  $pnp = $_.PNPDeviceID
  $reg = $regAdapters | Where-Object { ($_.MatchId -and $pnp -and $pnp.ToLower().Contains($_.MatchId.ToLower())) -or ($_.Desc -and $_.Desc -eq $name) } | Select-Object -First 1
  [PSCustomObject]@{
    name = $name
    compatibility = $_.AdapterCompatibility
    driverVersion = $_.DriverVersion
    pnpDeviceId = $pnp
    adapterRam = if ($null -ne $_.AdapterRAM) { [double]$_.AdapterRAM } else { $null }
    qwMemorySize = if ($reg -and $null -ne $reg.Qw) { [double]$reg.Qw } else { $null }
  }
}
[PSCustomObject]@{
  cpuModel = if ($proc) { $proc.Name } else { $null }
  physicalCores = if ($proc -and $null -ne $proc.NumberOfCores) { [int]$proc.NumberOfCores } else { $null }
  gpus = @($ctrls)
} | ConvertTo-Json -Depth 4 -Compress
`.trim();

  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 6000, maxBuffer: 1024 * 1024, windowsHide: true, signal },
    );
    const trimmed = stdout.trim();
    if (!trimmed) return { failed: true, notes: ['PowerShell не повернув даних про GPU.'] };
    const parsed = JSON.parse(trimmed) as { cpuModel?: string; physicalCores?: number; gpus?: RawWindowsGpuEntry | RawWindowsGpuEntry[] };
    const gpus = Array.isArray(parsed.gpus) ? parsed.gpus : parsed.gpus ? [parsed.gpus] : [];
    return {
      cpuModel: parsed.cpuModel ?? null,
      physicalCores: typeof parsed.physicalCores === 'number' ? parsed.physicalCores : null,
      gpus,
    };
  } catch {
    return { failed: true, notes: ['Не вдалося виконати системне опитування GPU; використано безпечні запасні значення ОС.'] };
  }
}

export class HardwareService {
  private cached: HardwareProfile | null = null;
  private inflight: Promise<HardwareProfile> | null = null;

  constructor(
    private readonly probe: HardwareProbe = defaultWindowsProbe,
    private readonly readOllamaVersion: (signal?: AbortSignal) => Promise<string | null> = ollamaVersion,
  ) {}

  current(): HardwareProfile | null {
    return this.cached;
  }

  async detect(options: { force?: boolean; signal?: AbortSignal } = {}): Promise<HardwareProfile> {
    if (!options.force && this.cached && Date.now() - this.cached.detectedAt < 300_000) {
      return this.cached;
    }
    if (!options.force && this.inflight) return this.inflight;

    const run = (async () => {
      const cpuList = cpus();
      const osCpuModel = cpuList[0]?.model?.trim() || 'Невідомий процесор';
      const osCoresLogical = cpuList.length || 1;
      const ramTotal = totalmem();
      const [probed, ver] = await Promise.all([
        this.probe(options.signal).catch((): RawHardwareProbeResult => ({
          failed: true,
          notes: ['Помилка читання апаратних датчиків системи.'],
        })),
        this.readOllamaVersion(options.signal).catch(() => null),
      ]);

      const parsed = parseWindowsGpuEntries(probed.gpus ?? []);
      const notes = [...(probed.notes ?? []), ...parsed.notes];
      const primary = selectPrimaryGpu(parsed.gpus);
      const discreteVram = parsed.gpus
        .filter(g => g.kind === 'discrete' && g.vramDedicatedBytes !== null)
        .reduce((sum, g) => sum + (g.vramDedicatedBytes ?? 0), 0);
      const primaryVram = primary?.vramDedicatedBytes ?? null;
      const totalDedicatedVramBytes = discreteVram > 0 ? discreteVram : primaryVram;
      const sharedSum = parsed.gpus
        .filter(g => g.vramSharedBytes !== null)
        .reduce((sum, g) => sum + (g.vramSharedBytes ?? 0), 0);
      const totalSharedVramBytes = sharedSum > 0 ? sharedSum : null;

      if (!parsed.gpus.length && !probed.failed) {
        notes.push('Дискретний або інтегрований GPU не виявлено або використовується лише CPU.');
      }

      const cpuModel = probed.cpuModel?.trim() || osCpuModel;
      const profile: HardwareProfile = {
        fingerprint: computeHardwareFingerprint({
          osPlatform: platform(),
          arch: arch(),
          cpuModel,
          cpuCoresLogical: osCoresLogical,
          totalRamBytes: ramTotal,
          gpus: parsed.gpus,
        }),
        osPlatform: platform(),
        osRelease: release(),
        arch: arch(),
        cpuModel,
        cpuCoresLogical: osCoresLogical,
        cpuCoresPhysical: probed.physicalCores ?? null,
        totalRamBytes: ramTotal,
        gpus: parsed.gpus,
        primaryGpuId: primary?.id ?? null,
        totalDedicatedVramBytes,
        totalSharedVramBytes,
        gpuDetectionStatus: parsed.gpus.length ? parsed.status : probed.failed ? 'unavailable' : 'unavailable',
        ollamaVersion: ver,
        detectedAt: Date.now(),
        notes,
      };
      this.cached = profile;
      return profile;
    })().finally(() => {
      this.inflight = null;
    });

    this.inflight = run;
    return run;
  }
}
