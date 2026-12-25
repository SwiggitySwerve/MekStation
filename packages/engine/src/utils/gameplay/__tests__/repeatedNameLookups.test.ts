/**
 * The computer player asks these questions for every weapon at every shot it
 * weighs, and the range overlay for every weapon in every hex, so an answer
 * that needs no search or text work must not start any.
 */
import type { IAmmoSlotState } from '@/types/gameplay';

import { normalizeAmmoWeaponType } from '../ammoTracking/state';
import { hasAmmoForAI } from '../ammoTracking/weapons';
import { firesArmorPiercing } from '../armorPiercing';
import { normalizeWeaponMountLocation } from '../hullDownRestrictions';
import { loadedSemiGuided } from '../indirectFireSemiGuided';

type Bin = Partial<IAmmoSlotState> & Pick<IAmmoSlotState, 'weaponType'>;

/** Bins that count how often a search asked them for their rounds. */
function countedBins(...bins: readonly Bin[]) {
  const seen = { searches: 0 };
  const ammoState: Record<string, IAmmoSlotState> = {};
  bins.forEach((given, index) => {
    const { remainingRounds = 10, ...rest } = given;
    ammoState[`bin-${index}`] = {
      binId: `bin-${index}`,
      location: 'left_torso',
      maxRounds: 10,
      isExplosive: true,
      ...rest,
      get remainingRounds() {
        seen.searches += 1;
        return remainingRounds;
      },
    };
  });
  return { ammoState, seen };
}

function replacementsDuring(run: () => void): number {
  const replace = jest.spyOn(String.prototype, 'replace');
  try {
    run();
    return replace.mock.calls.length;
  } finally {
    replace.mockRestore();
  }
}

const AC5 = { id: 'ac-5-1', name: 'AC/5' };
const LRM10 = { id: 'lrm-10-1', name: 'LRM 10' };

describe('questions about special rounds', () => {
  it('search no bins on a unit that carries only standard rounds', () => {
    const { ammoState, seen } = countedBins(
      { weaponType: 'AC/5' },
      { weaponType: 'LRM 10' },
    );

    expect(firesArmorPiercing(ammoState, AC5)).toBe(false);
    expect(loadedSemiGuided(ammoState, LRM10)).toBe(false);
    expect(seen.searches).toBe(0);
  });

  it('still follow the bin each weapon draws from', () => {
    const { ammoState } = countedBins(
      { weaponType: 'AC/5', munition: 'armor-piercing' },
      { weaponType: 'LRM 10', munition: 'semi-guided' },
    );

    expect(firesArmorPiercing(ammoState, AC5)).toBe(true);
    expect(firesArmorPiercing(ammoState, LRM10)).toBe(false);
    expect(loadedSemiGuided(ammoState, LRM10)).toBe(true);
    expect(loadedSemiGuided(ammoState, AC5)).toBe(false);
  });

  it('pass over a special bin that is empty', () => {
    const { ammoState } = countedBins(
      { weaponType: 'AC/5', munition: 'armor-piercing', remainingRounds: 0 },
      { weaponType: 'AC/5' },
      { weaponType: 'LRM 10 Semi-guided', remainingRounds: 0 },
      { weaponType: 'LRM 10' },
    );

    expect(firesArmorPiercing(ammoState, AC5)).toBe(false);
    expect(loadedSemiGuided(ammoState, LRM10)).toBe(false);
  });
});

describe('names that come back all battle long', () => {
  it('reads a mount location in either case without text work', () => {
    const read = () => {
      expect(normalizeWeaponMountLocation('LEFT_ARM')).toBe('left_arm');
      expect(normalizeWeaponMountLocation('right_torso')).toBe('right_torso');
    };

    expect(replacementsDuring(read)).toBe(0);
    expect(normalizeWeaponMountLocation(' Left  Arm ')).toBe('left_arm');
    expect(normalizeWeaponMountLocation('Turret 2')).toBe('turret_2');
  });

  it('works out a weapon type once, and again after many other names', () => {
    expect(normalizeAmmoWeaponType('Rotary AC/5')).toBe('rac-5');
    const again = () =>
      expect(normalizeAmmoWeaponType('Rotary AC/5')).toBe('rac-5');
    expect(replacementsDuring(again)).toBe(0);

    for (let i = 0; i < 2_500; i++) normalizeAmmoWeaponType(`Imported ${i}`);
    expect(replacementsDuring(again)).toBeGreaterThan(0);
  });

  it('asks what a weapon is only when it is out of rounds', () => {
    let reads = 0;
    const laser = {
      ammoPerTon: 0,
      get name() {
        reads += 1;
        return 'Medium Laser';
      },
    };

    expect(hasAmmoForAI(laser, undefined)).toBe(true);
    const readsWithoutCount = reads;
    expect(hasAmmoForAI(laser, 0)).toBe(true);
    expect(readsWithoutCount).toBe(1);
  });
});
