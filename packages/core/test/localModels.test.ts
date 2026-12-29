import { describe, expect, it } from 'vitest';
import { type DeviceAi, GENERIC_MODEL, CHECK_COUNT, checkInputs, checkScore, npuModelFor, pickBackend } from '../src';

const odin = (...models: Array<typeof GENERIC_MODEL>): DeviceAi => ({ soc: 'CQ8725S', npuLibs: true, npuCrashed: false, files: models.map(({ file, size }) => ({ name: file, size })) });
const npu = npuModelFor('CQ8725S')!;

describe('choosing what runs the on-device model', () => {
  it('uses the preferred backend where it can, and falls back to the CPU when the NPU cannot', () => {
    const both = odin(GENERIC_MODEL, npu);
    expect(pickBackend('npu', both, false)).toEqual({ backend: 'npu', model: npu });
    expect(pickBackend('gpu', both, false)?.backend).toBe('gpu');
    for (const [device, down] of [[both, true], [{ ...both, npuCrashed: true }, false], [{ ...both, npuLibs: false }, false]] as const) {
      expect(pickBackend('npu', device, down)).toEqual({ backend: 'cpu', model: GENERIC_MODEL });
    }
  });
  it('has nothing to run with only an NPU file that is down or was never chosen', () => {
    expect(pickBackend('npu', odin(npu), true)).toBeUndefined();
    expect(pickBackend('cpu', odin(npu), false)).toBeUndefined();
  });
  it('passes vectors that rank each question\'s own passage first, and fails NaN, zero and muddled ones', () => {
    expect(checkInputs(npu.file)).toHaveLength(CHECK_COUNT * 2);
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    expect(checkScore([...axes, ...axes])).toBe(CHECK_COUNT);
    expect(checkScore([...axes, axes[1]!, axes[2]!, axes[0]!])).toBe(0);
    for (const bad of [[NaN, 0, 0], [0, 0, 0], [1, 1, 1]]) expect(checkScore(Array.from({ length: 6 }, () => bad))).toBe(0);
  });
});
