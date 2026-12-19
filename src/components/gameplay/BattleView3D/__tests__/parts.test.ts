/**
 * Verifies Orbit 3D non-miniature mech fallback uses a clean low-profile
 * tactical marker (TACTICAL_MECH) instead of a blocky multi-box robot.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { partsFor } from '../BattleView3D.parts';

describe('BattleView3D.parts tactical mech marker', () => {
  it('renders a clean low-profile tactical marker for mech tokens without an artist sculpt', () => {
    const light = partsFor('mech', false);
    const heavy = partsFor('mech', true);
    expect(light).toEqual(heavy);
    expect(light.length).toBeGreaterThanOrEqual(2);
    expect(light.length).toBeLessThanOrEqual(4);
    expect(light.some((p) => p.tone === 'glass')).toBe(false);
    const maxTop = Math.max(...light.map((p) => p.position[1] + p.size[1] / 2));
    expect(maxTop).toBeLessThanOrEqual(0.65);
  });

  it('preserves contact, vehicle, and small markers unchanged', () => {
    expect(partsFor('contact', false)).toHaveLength(2);
    expect(partsFor('vehicle', false)).toHaveLength(4);
    expect(partsFor('small', false)).toHaveLength(4);
  });
});
