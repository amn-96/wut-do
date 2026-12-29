import { describe, expect, it } from 'vitest';
import { type DeviceAi, GENERIC_MODEL, cosine, npuModelFor, npuTestPasses, pickBackend } from '../src';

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
  it('fails NaN, zero and wrong NPU vectors', () => {
    const reference = [0.6, 0.8];
    expect(npuTestPasses(cosine([0.6, 0.79], reference))).toBe(true);
    for (const bad of [[NaN, 0.8], [0, 0], [0.8, -0.6]]) expect(npuTestPasses(cosine(bad, reference))).toBe(false);
  });
});
