import { documentInputs, questionInput } from './content/retrieval';
/** On-device embedding models: EmbeddingGemma 2 270M as built for LiteRT-LM by litert-community (Apache 2.0). */
export interface LocalModel {
  file: string;
  size: number;
  sha256: string;
}

const REPO = 'https://huggingface.co/litert-community/embeddinggemma-2-text-270m-litert-lm';
const NAME = 'embeddinggemma-2-text-270m';

export const localModelUrl = ({ file }: LocalModel) => `${REPO}/resolve/main/${file}`;

/** Runs on CPU and GPU of any device. */
export const GENERIC_MODEL: LocalModel = { file: `${NAME}.litertlm`, size: 164626432, sha256: '2d079ee2f6f066b1f368e8d7c819f55214eaef1d0513b312321901f30ab286fb' };

const qualcomm = (soc: string, size: number, sha256: string): LocalModel => ({ file: `${NAME}_Qualcomm_${soc}.litertlm`, size, sha256 });
const SM8550 = qualcomm('SM8550', 207896576, '6a5043146940e738cfa9111aa445b1cdb3dc7bbef30caef367622f14ada1a895');
const SM8750 = qualcomm('SM8750', 187596800, 'b5615709768db4ca4fb4f04514e7e41b0680ccb12dd5f90371193f7fd12e7c99');

/** NPU builds by `Build.SOC_MODEL`. */
const NPU_MODELS: Record<string, LocalModel> = {
  SM8550,
  QCS8550: SM8550,
  SM8650: qualcomm('SM8650', 207798272, '7dabcb17eed982d6de4435aaf29cc56147a627f6ab20a1e37aadd7af5399457b'),
  SM8750,
  // What the Odin 3 calls its 8 Elite.
  CQ8725S: SM8750,
  SM8850: qualcomm('SM8850', 202293248, '72992b649c812ae9e30ffa9ad88fc662e649f7b643500d28051fbd457ad0d22a'),
};

export const npuModelFor = (soc: string): LocalModel | undefined => NPU_MODELS[soc];

export type Backend = 'cpu' | 'gpu' | 'npu';

/** What the native plugin knows of the device. `npuCrashed`: trying the NPU took the app down last time. */
export interface DeviceAi { soc: string; npuLibs: boolean; npuCrashed: boolean; files: Array<{ name: string; size: number }> }

/** The backends whose model file is installed, with that file. */
export function installedBackends({ soc, npuLibs, files }: DeviceAi): Array<{ backend: Backend; model: LocalModel }> {
  const has = (model?: LocalModel): model is LocalModel => files.some((file) => file.name === model?.file);
  const npu = npuModelFor(soc);
  return [
    ...(has(GENERIC_MODEL) ? (['cpu', 'gpu'] as const).map((backend) => ({ backend, model: GENERIC_MODEL })) : []),
    ...(npuLibs && has(npu) ? [{ backend: 'npu' as const, model: npu }] : []),
  ];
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
