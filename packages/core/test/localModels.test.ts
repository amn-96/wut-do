import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type DeviceAi, ENGINE_VERSION, GENERIC_MODEL, CHECK_COUNT, checkInputs, checkScore, downloadPlan, engineFor, installedBackends, loadableFor, npuModelFor, pickBackend, unusedEngine } from '../src';

const stored = (list: Array<{ file: string; size: number }>) => list.map(({ file, size }) => ({ name: file, size }));
const odin = (...models: Array<typeof GENERIC_MODEL>): DeviceAi => ({ soc: 'CQ8725S', arm64: true, npuCrashed: false, files: stored(models), engine: stored(models.flatMap(engineFor)) });
const npu = npuModelFor('CQ8725S')!;
const names = (list: Array<{ file: string }>) => list.map(({ file }) => file);

describe('choosing what runs the on-device model', () => {
  const npuDown = new Set(['npu'] as const);
  it('uses the preferred backend where it can, else the GPU, else the CPU', () => {
    const both = odin(GENERIC_MODEL, npu);
    expect(pickBackend('npu', both, new Set())).toEqual({ backend: 'npu', model: npu });
    expect(pickBackend('cpu', both, new Set())?.backend).toBe('cpu');
    for (const [device, down] of [[both, npuDown], [{ ...both, npuCrashed: true }, new Set<never>()], [{ ...both, engine: stored(engineFor(GENERIC_MODEL)) }, new Set<never>()]] as const) {
      expect(pickBackend('npu', device, down)).toEqual({ backend: 'gpu', model: GENERIC_MODEL });
    }
    expect(pickBackend('gpu', both, new Set(['gpu', 'npu'] as const))?.backend).toBe('cpu');
  });
  it('has nothing to run with only an NPU file that is down or was never chosen', () => {
    expect(pickBackend('npu', odin(npu), npuDown)).toBeUndefined();
    expect(pickBackend('gpu', odin(npu), new Set())).toBeUndefined();
  });
  it('passes vectors that rank each question\'s own passage first, and fails NaN, zero and muddled ones', () => {
    expect(checkInputs(npu.file)).toHaveLength(CHECK_COUNT * 2);
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    expect(checkScore([...axes, ...axes])).toBe(CHECK_COUNT);
    expect(checkScore([...axes, axes[1]!, axes[2]!, axes[0]!])).toBe(0);
    for (const bad of [[NaN, 0, 0], [0, 0, 0], [1, 1, 1]]) expect(checkScore(Array.from({ length: 6 }, () => bad))).toBe(0);
  });
});

describe('fetching the on-device engine', () => {
  const fresh = odin();

  it('fetches only the libraries for the chip, then the model, sharing what two models both need', () => {
    const [cpu] = downloadPlan(fresh, [GENERIC_MODEL]);
    expect(names(cpu!.parts)).toEqual(['libLiteRt.so', 'liblitertlm_jni.so', 'libLiteRtClGlAccelerator.so', GENERIC_MODEL.file]);
    const [forNpu, fallback] = downloadPlan(fresh, [npu, GENERIC_MODEL]);
    expect(names(forNpu!.parts).filter((file) => file.includes('HtpV'))).toEqual(['libQnnHtpV79Stub.so', 'libQnnHtpV79Skel.so']);
    expect(names(fallback!.parts)).toEqual([GENERIC_MODEL.file]);
    for (const [soc, htp] of [['SM8550', 73], ['QCS8550', 73], ['SM8650', 75], ['SM8750', 79], ['SM8850', 81]] as const) {
      expect(names(engineFor(npuModelFor(soc)!))).toContain(`libQnnHtpV${htp}Skel.so`);
    }
  });

  it('keeps models downloaded before the engine left the app, needing only the engine to run them again', () => {
    const upgraded = { ...odin(GENERIC_MODEL, npu), engine: [] };
    expect(installedBackends(upgraded)).toEqual([]);
    const parts = downloadPlan(upgraded, [GENERIC_MODEL, npu]).flatMap((plan) => plan.parts);
    expect(parts.every((part) => 'offset' in part)).toBe(true);
    expect(installedBackends({ ...upgraded, engine: stored(parts) }).map(({ backend }) => backend)).toEqual(['cpu', 'gpu', 'npu']);
  });

  it('never hands the DSP\'s Hexagon library to the app to load, and loads the runtime before what links to it', () => {
    const libs = loadableFor(npu);
    expect(libs.some((file) => file.endsWith('Skel.so'))).toBe(false);
    expect(libs.indexOf('libLiteRt.so')).toBeLessThan(libs.indexOf('liblitertlm_jni.so'));
  });

  it('frees the libraries no remaining model needs', () => {
    const both = odin(GENERIC_MODEL, npu);
    expect(unusedEngine(both)).toEqual([]);
    expect(unusedEngine({ ...both, files: stored([GENERIC_MODEL]) })).toContain('libQnnHtp.so');
    expect(unusedEngine({ ...both, files: stored([GENERIC_MODEL]) })).not.toContain('libLiteRt.so');
    expect(unusedEngine({ ...both, files: [] })).toEqual(both.engine.map(({ name }) => name));
  });

  it('pins libraries of the same LiteRT-LM as the Java classes in the app', () => {
    const gradle = readFileSync(new URL('../../web/android/app/build.gradle', import.meta.url), 'utf8');
    expect(ENGINE_VERSION).toContain(`litertlm-${/litertlm-android:([\d.]+)/.exec(gradle)![1]}_`);
  });
});
