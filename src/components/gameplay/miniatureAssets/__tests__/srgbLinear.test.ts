/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { createHash } from 'node:crypto';

import { linearChannel, SRGB_TO_LINEAR } from '../srgbLinear';

// The numbers pack-1 was built with. Changing one changes the bytes of every
// model file, so every SHA-256 in both manifests.
const TABLE_SHA256 =
  'ec43c4783574fbaf3f9b96d37283849a55ecd277e038f835243b967d2d98c71a';

function transfer(channel: number): number {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

describe('sRGB to linear table', () => {
  it('holds the exact numbers stored in the published model files', () => {
    expect(SRGB_TO_LINEAR).toHaveLength(256);
    expect(
      createHash('sha256').update(JSON.stringify(SRGB_TO_LINEAR)).digest('hex'),
    ).toBe(TABLE_SHA256);
  });

  it('is the sRGB transfer function, to the last digit an engine may round', () => {
    for (let channel = 0; channel < 256; channel++) {
      const computed = transfer(channel);
      const stored = linearChannel(channel);
      // Division is exact everywhere. Only the power may differ, by one step.
      if (channel / 255 <= 0.04045) expect(stored).toBe(computed);
      else
        expect(Math.abs(stored - computed)).toBeLessThanOrEqual(
          2 * Number.EPSILON * computed,
        );
    }
  });

  it('rises from black to white without a repeat', () => {
    expect(linearChannel(0)).toBe(0);
    expect(linearChannel(255)).toBe(1);
    for (let channel = 1; channel < 256; channel++)
      expect(linearChannel(channel)).toBeGreaterThan(
        linearChannel(channel - 1),
      );
  });

  it.each([-1, 256, 1.5, Number.NaN])('refuses %p as a channel', (channel) => {
    expect(() => linearChannel(channel)).toThrow('whole number from 0 to 255');
  });
});
