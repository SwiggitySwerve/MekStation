/**
 * Sibling light scouts get different miniature kits at the same weight, and
 * part lists scale about the ground.
 */

import {
  MiniatureKit,
  MiniatureProfile,
  resolveMiniatureKit,
  resolveMiniatureProfile,
} from '@/components/gameplay/sprites/mechMiniatureProfiles';

import {
  MechPartGroup,
  MechPartMaterial,
  scaleMechParts,
  type IMechPart,
} from '../mechKit';

function topZ(parts: readonly IMechPart[]): number {
  return Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2));
}

describe('resolveMiniatureKit', () => {
  it('gives the two light scout families different kits', () => {
    const wasp = resolveMiniatureKit({ name: 'Wasp WSP-1A' });
    const stinger = resolveMiniatureKit({ name: 'Stinger STG-3R' });
    expect(wasp).toBe(MiniatureKit.Fins);
    expect(stinger).toBe(MiniatureKit.Pods);
    expect(
      resolveMiniatureProfile({
        name: 'Wasp WSP-1A',
        weight: 'light',
        archetype: 'humanoid',
      }),
    ).toBe(
      resolveMiniatureProfile({
        name: 'Stinger STG-3R',
        weight: 'light',
        archetype: 'humanoid',
      }),
    );
  });

  it('falls back to the standard kit for unknown or redacted names', () => {
    expect(resolveMiniatureKit({ name: 'Hidden contact' })).toBe(
      MiniatureKit.Standard,
    );
    expect(resolveMiniatureKit({})).toBe(MiniatureKit.Standard);
  });
});

describe('scaleMechParts', () => {
  it('keeps a figure on the ground and scales its height', () => {
    const box = (id: string, z: number): IMechPart => ({
      id,
      material: MechPartMaterial.Armor,
      group: MechPartGroup.Lower,
      center: [2, 3, z],
      size: [4, 4, 10],
      bevel: 1,
    });
    const small = [box('foot', 5), box('head', 39)];
    const big = scaleMechParts(small, 1.25);
    const minZ = Math.min(...big.map((p) => p.center[2] - p.size[2] / 2));
    expect(minZ).toBeCloseTo(0, 5);
    expect(topZ(big)).toBeCloseTo(topZ(small) * 1.25, 5);
  });
});
