import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { type Backend, type DeviceAi, type EngineFile, ENGINE_VERSION, GENERIC_MODEL, type LocalModel, CHECK_COUNT, checkInputs, checkScore, cosine, documentInputs, installedBackends, installedModels, engineFor, missingEngine, localModelUrl, pickBackend } from '@wutdo/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { inBatches } from './ai';
import { log } from './deviceHttp';

/** Android's `LocalAiPlugin`: the on-device embedding model and its engine, whose version is `engine`. Vectors come normalized. */
interface LocalAiPlugin {
  deviceInfo(options: { engine: string }): Promise<DeviceAi>;
  /** Resolves once the file is verified. A cancelled one rejects with code `cancelled` and resumes next time. */
  download(options: { url: string; name: string; size: number; sha256: string; engine?: string; offset?: number }): Promise<void>;
  cancelDownload(): Promise<void>;
  remove(options: { name: string; engine?: string }): Promise<void>;
  embed(options: { file: string; backend: Backend; inputs: string[]; engine: string; libs: string[] }): Promise<{ vectors: number[][]; loadMs: number; ms: number }>;
  addListener(event: 'progress', listener: (progress: { received: number }) => void): Promise<PluginListenerHandle>;
}
const LocalAi = registerPlugin<LocalAiPlugin>('LocalAi');

export const onDevice = Capacitor.isNativePlatform();

const readDevice = () => LocalAi.deviceInfo({ engine: ENGINE_VERSION });
const embed = (model: LocalModel, backend: Backend, inputs: string[]) =>
  LocalAi.embed({ file: model.file, backend, inputs, engine: ENGINE_VERSION, libs: engineFor(model).map(({ file }) => file) });

// ---- model and engine files ----
/** The running download, of the runtimes or of a model `name`d by its file, or how the last one failed. Kept here so it outlives the settings page. */
export const RUNTIMES = 'runtimes';
interface Download { name: string; received: number; total: number; error?: string }
let download: Download | undefined;
/** Bytes of it fetched before the file now arriving. */
let fetched = 0;
let cancelled = false;
const listeners = new Set<() => void>();
const setDownload = (next?: Download) => { download = next; listeners.forEach((listener) => listener()); };
if (onDevice) void LocalAi.addListener('progress', ({ received }) => { if (download && !download.error) setDownload({ ...download, received: fetched + received }); });

export const downloadState = () => download;
export const subscribeDownload = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useDownload = () => useSyncExternalStore(subscribeDownload, downloadState);
export const downloading = () => !!download && !download.error;

async function fetchAll(downloads: Array<{ name: string; parts: Array<EngineFile | LocalModel> }>) {
  cancelled = false;
  for (const { name, parts } of downloads) {
    const started = { name, received: 0, total: parts.reduce((sum, { size }) => sum + size, 0) };
    fetched = 0;
    setDownload(started);
    for (const part of parts) {
      try {
        // The plugin only sees a cancel while a file is arriving.
        if (cancelled) return setDownload();
        await LocalAi.download({
          name: part.file, size: part.size, sha256: part.sha256,
          ...('offset' in part ? { url: part.url, offset: part.offset, engine: ENGINE_VERSION } : { url: localModelUrl(part) }),
        });
      } catch (e) {
        const { code, message } = e as Error & { code?: string };
        return setDownload(code === 'cancelled' ? undefined : { ...started, error: message });
      }
      fetched += part.size;
    }
  }
  setDownload();
}
/** Every library this chip can use that isn't here yet. */
export const downloadRuntimes = async () => fetchAll([{ name: RUNTIMES, parts: missingEngine(await readDevice()) }]);
export const downloadModels = (models: LocalModel[]) => fetchAll(models.map((model) => ({ name: model.file, parts: [model] })));
export const cancelDownload = () => { cancelled = true; return LocalAi.cancelDownload(); };
export const removeModel = ({ file }: LocalModel) => LocalAi.remove({ name: file });
export async function removeRuntimes() {
  for (const { name } of (await readDevice()).engine) await LocalAi.remove({ name, engine: ENGINE_VERSION });
}

/** Disk the downloaded models and engine take; they are outside the browser's storage estimate. */
export async function modelBytes() {
  if (!onDevice) return undefined;
  const { files, engine } = await readDevice();
  return [...files, ...engine].reduce((sum, { size }) => sum + size, 0);
}

/** The device and what is installed on it, read again when `refresh` changes; undefined in a browser. */
export function useDeviceAi(refresh?: unknown) {
  const [device, setDevice] = useState<DeviceAi>();
  useEffect(() => { if (onDevice) void readDevice().then(setDevice); }, [refresh]);
  return device;
}

// ---- embedding ----
/** Backends that failed; left alone until the next launch. */
const down = new Set<Backend>();
let npuTested = false;

/** What the next embedding runs on. */
export const activeBackend = (preferred: Backend, device: DeviceAi) => pickBackend(preferred, device, down)?.backend;

/** How many of the check's questions the NPU gets right; all of them lets it be used this launch. */
export async function testNpu(model: LocalModel): Promise<number> {
  const score = checkScore((await embed(model, 'npu', checkInputs(model.file))).vectors);
  log(`NPU test: ${score} of ${CHECK_COUNT}`);
  npuTested = score === CHECK_COUNT;
  if (npuTested) down.delete('npu'); else down.add('npu');
  return score;
}

/** `model` names what made the vectors. */
export interface Embedder { model: string; embed(inputs: string[], onBatch?: (done: number) => boolean): Promise<number[][]> }

/** Runs `work` with the on-device model. When the GPU or NPU fails, `work` starts over on the next one, so one guide's vectors never mix models. */
export async function withLocalEmbedder<T>(preferred: Backend, work: (embedder: Embedder) => Promise<T>): Promise<T> {
  const device = await readDevice();
  const chosen = pickBackend(preferred, device, down);
  if (!chosen) {
    if (installedModels(device).length && !installedBackends(device).length) {
      throw new Error('Search on this device needs its runtime libraries. Tap Set up in Settings > Integrations > AI Providers; your models are kept.');
    }
    throw new Error(preferred === 'npu'
      ? 'Search on this device is unavailable: the NPU did not start. Download the CPU/GPU model in Settings > Integrations > AI Providers.'
      : 'No on-device model can run yet. In Settings > Integrations > AI Providers, download the CPU/GPU model or choose NPU under Run on.');
  }
  const { backend, model } = chosen;
  const embedBatch = async (inputs: string[]) => {
    try {
      if (backend === 'npu' && !npuTested) {
        await testNpu(model);
        if (!npuTested) throw new Error('The NPU failed its test.');
      }
      return (await embed(model, backend, inputs)).vectors;
    } catch (e) {
      if (backend !== 'cpu') { down.add(backend); log(`${backend.toUpperCase()} failed: ${(e as Error).message}`); }
      throw e;
    }
  };
  try {
    return await work({ model: model.file, embed: (inputs, onBatch) => inBatches(inputs, embedBatch, onBatch) });
  } catch (e) {
    if (down.has(backend)) return withLocalEmbedder(preferred, work);
    throw e;
  }
}

// ---- speed test ----
const SPEED_TEXT = [
  'From the entrance hall, head north past the two broken statues and drop into the flooded corridor. Push the wooden block onto the pressure plate to lower the water, then climb the ladder on the east wall.',
  'The chest behind the waterfall holds 200 gold and a Healing Draught. You cannot reach it until you have the grappling claw, so mark the spot and come back after the second boss.',
  'Boss: the Stone Warden. It slams the floor three times, then stays still for a few seconds. Strike the glowing core on its back with arrows or a charged sword attack, and keep to the outer ring when it spins.',
  'Talk to the ferryman at night to start the lantern side quest. He asks for three fireflies, found in the marsh, the old orchard and the well behind the inn. The reward is a ring that halves poison damage.',
  'Before leaving town, sell the spare iron ore and buy two antidotes. The road to the mountain pass is patrolled by wolves that attack in packs, so fight them near the narrow bridge one at a time.',
];
/** As long as a typical guide passage (~1,000 characters), each one different. */
const SPEED_PASSAGES = Array.from({ length: 32 }, (_, i) => ({ heading: `Walkthrough > Area ${i + 1}`, text: Array.from({ length: 5 }, (_, n) => SPEED_TEXT[(i + n * (1 + (i % 4))) % SPEED_TEXT.length]).join(' '), pos: {} }));

export interface SpeedRun { backend: Backend; loadMs?: number; perSecond?: number; score?: number; cpuAgreement?: number; error?: string }

export const speedLine = ({ backend, loadMs, perSecond, score, cpuAgreement, error }: SpeedRun) => `${backend.toUpperCase()}: ${error ?? [
  loadMs ? `load ${(loadMs / 1000).toFixed(1)} s` : 'already loaded',
  `${perSecond!.toFixed(1)} passages/s`,
  `test ${score} of ${CHECK_COUNT}`,
  ...(cpuAgreement === undefined ? [] : [`agrees with CPU ${cpuAgreement.toFixed(4)}`]),
].join(', ')}`;

/** Times every installed backend; one that fails reports why and the rest still run. */
export async function speedTest(device: DeviceAi, onRun: (run: SpeedRun) => void) {
  const inputs = documentInputs(GENERIC_MODEL.file, SPEED_PASSAGES);
  let cpuVectors: number[][] | undefined;
  for (const { backend, model } of installedBackends(device)) {
    const run: SpeedRun = { backend };
    try {
      const first = await embed(model, backend, checkInputs(model.file));
      const { vectors, ms } = await embed(model, backend, inputs);
      run.loadMs = first.loadMs;
      run.perSecond = (inputs.length / ms) * 1000;
      run.score = checkScore(first.vectors);
      if (backend === 'cpu') cpuVectors = vectors;
      else if (cpuVectors) run.cpuAgreement = vectors.reduce((sum, vector, i) => sum + cosine(vector, cpuVectors![i]!), 0) / vectors.length;
    } catch (e) {
      run.error = (e as Error).message;
    }
    log(`Speed test (${device.soc}) ${speedLine(run)}`);
    onRun(run);
  }
}
