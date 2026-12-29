import { describe, expect, it } from 'vitest';
import { type DeviceAi, GENERIC_MODEL, CHECK_COUNT, checkInputs, checkScore, npuModelFor, pickBackend } from '../src';

const odin = (...models: Array<typeof GENERIC_MODEL>): DeviceAi => ({ soc: 'CQ8725S', npuLibs: true, npuCrashed: false, files: models.map(({ file, size }) => ({ name: file, size })) });
const npu = npuModelFor('CQ8725S')!;

describe('choosing what runs the on-device model', () => {
  const npuDown = new Set(['npu'] as const);
  it('uses the preferred backend where it can, else the GPU, else the CPU', () => {
    const both = odin(GENERIC_MODEL, npu);
    expect(pickBackend('npu', both, new Set())).toEqual({ backend: 'npu', model: npu });
    expect(pickBackend('cpu', both, new Set())?.backend).toBe('cpu');
    for (const [device, down] of [[both, npuDown], [{ ...both, npuCrashed: true }, new Set<never>()], [{ ...both, npuLibs: false }, new Set<never>()]] as const) {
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
