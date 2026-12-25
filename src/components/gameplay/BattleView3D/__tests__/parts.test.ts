/**
 * Verifies Orbit 3D non-miniature mech fallback uses a clean low-profile
 * tactical marker (TACTICAL_MECH) instead of a blocky multi-box robot.
 */
import { partsFor } from '../BattleView3D.parts';

describe('BattleView3D.parts tactical mech marker', () => {
  it('renders a clean low-profile tactical marker for mech tokens without an artist sculpt', () => {
    const mech = partsFor('mech');
    expect(mech.length).toBeGreaterThanOrEqual(2);
    expect(mech.length).toBeLessThanOrEqual(4);
    expect(mech.some((p) => p.tone === 'glass')).toBe(false);
    const maxTop = Math.max(...mech.map((p) => p.position[1] + p.size[1] / 2));
    expect(maxTop).toBeLessThanOrEqual(0.65);
  });

  it('preserves contact, vehicle, and small markers unchanged', () => {
    expect(partsFor('contact')).toHaveLength(2);
    expect(partsFor('vehicle')).toHaveLength(4);
    expect(partsFor('small')).toHaveLength(4);
  });
});
