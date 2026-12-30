import { documentInputs, questionInput } from './content/retrieval';
import { ENGINE_FILES } from './engineFiles';
/** On-device embedding models: EmbeddingGemma 2 270M as built for LiteRT-LM by litert-community (Apache 2.0). */
export interface LocalModel {
  file: string;
  size: number;
  sha256: string;
  /** Hexagon version of the chip an NPU build is for. */
  htp?: number;
}

const REPO = 'https://huggingface.co/litert-community/embeddinggemma-2-text-270m-litert-lm';
const NAME = 'embeddinggemma-2-text-270m';

export const localModelUrl = ({ file }: LocalModel) => `${REPO}/resolve/main/${file}`;

/** Runs on CPU and GPU of any device. */
export const GENERIC_MODEL: LocalModel = { file: `${NAME}.litertlm`, size: 164626432, sha256: '2d079ee2f6f066b1f368e8d7c819f55214eaef1d0513b312321901f30ab286fb' };

const qualcomm = (soc: string, htp: number, size: number, sha256: string): LocalModel => ({ file: `${NAME}_Qualcomm_${soc}.litertlm`, size, sha256, htp });
const SM8550 = qualcomm('SM8550', 73, 207896576, '6a5043146940e738cfa9111aa445b1cdb3dc7bbef30caef367622f14ada1a895');
const SM8750 = qualcomm('SM8750', 79, 187596800, 'b5615709768db4ca4fb4f04514e7e41b0680ccb12dd5f90371193f7fd12e7c99');

/** NPU builds by `Build.SOC_MODEL`. */
const NPU_MODELS: Record<string, LocalModel> = {
  SM8550,
  QCS8550: SM8550,
  SM8650: qualcomm('SM8650', 75, 207798272, '7dabcb17eed982d6de4435aaf29cc56147a627f6ab20a1e37aadd7af5399457b'),
  SM8750,
  // What the Odin 3 calls its 8 Elite.
  CQ8725S: SM8750,
  SM8850: qualcomm('SM8850', 81, 202293248, '72992b649c812ae9e30ffa9ad88fc662e649f7b643500d28051fbd457ad0d22a'),
};

export const npuModelFor = (soc: string): LocalModel | undefined => NPU_MODELS[soc];

export type Backend = 'cpu' | 'gpu' | 'npu';

export type EngineFile = (typeof ENGINE_FILES)[number];

/** The native libraries `model` runs on, each after the ones it links to, which is the order to load them in. */
export const engineFor = ({ htp }: LocalModel): EngineFile[] => [
  'libLiteRt.so', 'liblitertlm_jni.so', 'libLiteRtClGlAccelerator.so',
  ...(htp ? ['libQnnSystem.so', 'libQnnHtp.so', `libQnnHtpV${htp}Stub.so`, `libQnnHtpV${htp}Skel.so`, 'libLiteRtDispatch_Qualcomm.so'] : []),
].map((name) => ENGINE_FILES.find(({ file }) => file === name)!);

/** The ones the app loads itself: a Skel is Hexagon code, which the DSP opens. */
export const loadableFor = (model: LocalModel) => engineFor(model).map(({ file }) => file).filter((file) => !file.endsWith('Skel.so'));

type Stored = Array<{ name: string; size: number }>;
/** What the native plugin knows of the device. `engine`: installed libraries. `npuCrashed`: trying the NPU took the app down last time. */
export interface DeviceAi { soc: string; arm64: boolean; npuCrashed: boolean; files: Stored; engine: Stored }

const stored = (list: Stored, file: string) => list.some(({ name }) => name === file);

export const installedModels = ({ soc, files }: DeviceAi) => [GENERIC_MODEL, npuModelFor(soc)].filter((model): model is LocalModel => !!model && stored(files, model.file));
export const missingEngine = ({ engine }: DeviceAi, model: LocalModel) => engineFor(model).filter(({ file }) => !stored(engine, file));
/** Installed libraries no installed model needs. */
export const unusedEngine = (device: DeviceAi) => device.engine.map(({ name }) => name).filter((name) => !installedModels(device).some((model) => engineFor(model).some(({ file }) => file === name)));

/** What still has to be fetched for each model to run, the engine first and nothing twice. */
export function downloadPlan({ files, engine }: DeviceAi, models: LocalModel[]) {
  const have = new Set([...files, ...engine].map(({ name }) => name));
  return models.map((model) => {
    const parts = [...engineFor(model), model].filter(({ file }) => !have.has(file));
    parts.forEach(({ file }) => have.add(file));
    return { model, parts, bytes: parts.reduce((sum, { size }) => sum + size, 0) };
  });
}

/** The backends whose model file and libraries are installed, with that file. */
export function installedBackends(device: DeviceAi): Array<{ backend: Backend; model: LocalModel }> {
  return installedModels(device).filter((model) => !missingEngine(device, model).length)
    .flatMap((model) => (model.htp ? ['npu' as const] : ['cpu' as const, 'gpu' as const]).map((backend) => ({ backend, model })));
}

/** The preferred backend where it can run, else the GPU, else the CPU. An NPU picked here still has to pass its test before it embeds. */
export function pickBackend(preferred: Backend, device: DeviceAi, down: ReadonlySet<Backend>) {
  const usable = installedBackends(device).filter(({ backend }) => !down.has(backend) && !(backend === 'npu' && device.npuCrashed));
  return [preferred, 'gpu', 'cpu'].map((wanted) => usable.find(({ backend }) => backend === wanted)).find(Boolean);
}

export const cosine = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i]!, 0) / (Math.hypot(...a) * Math.hypot(...b));

/** Passages the NPU has to tell apart before it is trusted. Its vectors differ from the CPU's, so they are judged by what they rank, not by a reference. */
const CHECKS = [
  { question: 'how do I get the small key?', heading: 'Forest Temple', text: 'Use the hookshot on the chest above the entrance to get the small key.' },
  { question: 'what is the lava serpent weak to?', heading: 'Fire Cavern', text: 'The lava serpent takes double damage from ice arrows. Freeze its head when it surfaces.' },
  { question: 'where can I sell my ore?', heading: 'Harbor Town', text: 'The merchant by the docks buys iron and silver ore at a better price than the blacksmith.' },
];
export const CHECK_COUNT = CHECKS.length;

/** What to embed for the check: the passages, then their questions. */
export const checkInputs = (model: string) => [...documentInputs(model, CHECKS.map((check) => ({ ...check, pos: {} }))), ...CHECKS.map(({ question }) => questionInput(model, question))];

/** How many questions rank their own passage clearly first. NaN and zero vectors rank none. */
export function checkScore(vectors: number[][]): number {
  const passages = vectors.slice(0, CHECK_COUNT);
  return vectors.slice(CHECK_COUNT).filter((question, own) => passages.every((passage, other) => other === own || cosine(question, passages[own]!) - cosine(question, passage) >= 0.05)).length;
}
