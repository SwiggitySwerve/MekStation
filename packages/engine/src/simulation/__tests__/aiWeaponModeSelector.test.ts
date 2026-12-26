/**
 * Tests for the AI Weapon-Mode Selector — multi-mode weapon mode choice.
 *
 * Covers `add-ai-resource-planning` Requirement "Multi-Mode Weapon Selection":
 * scenarios "Rate-of-fire weapon drops to single fire under
 * heat pressure", and "Single-mode weapon passes through unchanged".
 */

import type { IWeapon, IWeaponFiringModes } from '../ai/types';

import {
  type IWeaponModeContext,
  selectWeaponMode,
} from '../ai/AIWeaponModeSelector';

const LBX_MODES: IWeaponFiringModes = {
  kind: 'cluster-slug',
  defaultModeId: 'Direct',
  modes: [
    { id: 'Direct', damage: 10, heat: 2, shotsPerTurn: 1 },
    { id: 'Cluster', damage: 6, heat: 2, shotsPerTurn: 1 },
  ],
};

const ULTRA_MODES: IWeaponFiringModes = {
  kind: 'rate-of-fire',
  defaultModeId: 'Direct',
  modes: [
    { id: 'Direct', damage: 5, heat: 1, shotsPerTurn: 1 },
    { id: 'Burst2', damage: 10, heat: 2, shotsPerTurn: 2 },
  ],
};

const MML_MODES: IWeaponFiringModes = {
  kind: 'ammo-mode',
  defaultModeId: 'LRM',
  modes: [
    { id: 'srm', damage: 2, heat: 4, shotsPerTurn: 1, ammoWeaponType: 'srm-5' },
    { id: 'LRM', damage: 1, heat: 4, shotsPerTurn: 1, ammoWeaponType: 'lrm-5' },
  ],
};

function lbxWeapon(overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id: 'lbx10',
    name: 'LB 10-X AC',
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
    damage: 10,
    heat: 2,
    minRange: 0,
    ammoPerTon: 10,
    destroyed: false,
    firingModes: LBX_MODES,
    ...overrides,
  };
}

function ultraWeapon(overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id: 'uac5',
    name: 'Ultra AC/5',
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
    damage: 5,
    heat: 1,
    minRange: 0,
    ammoPerTon: 20,
    destroyed: false,
    firingModes: ULTRA_MODES,
    ...overrides,
  };
}

function mmlWeapon(overrides: Partial<IWeapon> = {}): IWeapon {
  return {
    id: 'mml5',
    name: 'MML 5',
    shortRange: 3,
    mediumRange: 8,
    longRange: 15,
    damage: 1,
    heat: 4,
    minRange: 0,
    ammoPerTon: 24,
    destroyed: false,
    firingModes: MML_MODES,
    ...overrides,
  };
}

function singleModeWeapon(): IWeapon {
  return {
    id: 'mlas',
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function ctx(overrides: Partial<IWeaponModeContext> = {}): IWeaponModeContext {
  return {
    distance: 5,
    heatHeadroom: 100,
    ammoTurnsRemaining: Infinity,
    ...overrides,
  };
}

describe('AIWeaponModeSelector.selectWeaponMode', () => {
  describe('LB-X cluster/slug', () => {
    // Green and Regular computers too: picking a round is no finer skill.
    it.each([true, false])(
      'fires the round the target calls for (mode selection %s)',
      (enabled) => {
        const pick = (cluster: boolean, distance: number) =>
          selectWeaponMode(
            lbxWeapon(),
            ctx({ callsForCluster: () => cluster, distance }),
            enabled,
          );
        expect(pick(true, 4)).toMatchObject({
          modeId: 'Cluster',
          effectiveDamage: 6,
        });
        expect(pick(false, 4)).toMatchObject({
          modeId: 'Direct',
          effectiveDamage: 10,
        });
        expect(pick(false, 14).modeId).toBe('Direct');
      },
    );

    it('fires the round it has left', () => {
      const pick = (cluster: boolean) =>
        selectWeaponMode(
          lbxWeapon(),
          ctx({
            callsForCluster: () => cluster,
            hasRounds: ({ id }) => (id === 'Cluster') !== cluster,
          }),
          true,
        ).modeId;
      expect(pick(true)).toBe('Direct');
      expect(pick(false)).toBe('Cluster');
    });
  });

  describe('Ultra/Rotary rate of fire', () => {
    it('picks the higher rate of fire when heat and ammo allow', () => {
      const sel = selectWeaponMode(
        ultraWeapon(),
        ctx({ heatHeadroom: 100, ammoTurnsRemaining: 40 }),
        true,
      );
      expect(sel.modeId).toBe('Burst2');
      // Two 5-point shots land 51/36 hits on average (cluster table).
      expect(sel.effectiveDamage).toBeCloseTo((5 * 51) / 36, 10);
    });

    it('drops to single fire when the heat budget cannot absorb double', () => {
      // Double mode generates 2 heat; only 1 point of headroom is left.
      const sel = selectWeaponMode(
        ultraWeapon(),
        ctx({ heatHeadroom: 1, ammoTurnsRemaining: 40 }),
        true,
      );
      expect(sel.modeId).toBe('Direct');
      expect(sel.effectiveHeat).toBe(1);
    });

    it('drops to single fire when the ammo runway is short', () => {
      // Only 4 rounds left — double fire (2/turn) leaves a 2-turn runway,
      // below the rate-of-fire ammo floor.
      const sel = selectWeaponMode(
        ultraWeapon(),
        ctx({ heatHeadroom: 100, ammoTurnsRemaining: 4 }),
        true,
      );
      expect(sel.modeId).toBe('Direct');
    });
  });

  describe('ammo-mode weapons', () => {
    it('picks SRM ammo mode at short range and LRM mode beyond short range', () => {
      const shortRange = selectWeaponMode(
        mmlWeapon(),
        ctx({ distance: 2 }),
        true,
      );
      const beyondShort = selectWeaponMode(
        mmlWeapon(),
        ctx({ distance: 7 }),
        true,
      );

      expect(shortRange.modeId).toBe('srm');
      expect(shortRange.ammoWeaponType).toBe('srm-5');
      expect(beyondShort.modeId).toBe('LRM');
      expect(beyondShort.ammoWeaponType).toBe('lrm-5');
    });
  });

  describe('MML ammunition (Princess FireControl.java:3812-3852)', () => {
    const pick = (distance: number, loaded: readonly string[]) =>
      selectWeaponMode(
        mmlWeapon(),
        ctx({ distance, hasRounds: ({ id }) => loaded.includes(id) }),
        true,
      ).modeId;

    it('fires short-range missiles to 5 hexes and long-range ones from 6', () => {
      const both = ['srm', 'LRM'];
      expect([4, 5, 6, 9].map((distance) => pick(distance, both))).toEqual([
        'srm',
        'srm',
        'LRM',
        'LRM',
      ]);
    });

    it('fires the kind it has left', () => {
      expect(pick(2, ['LRM'])).toBe('LRM');
      expect(pick(8, ['srm'])).toBe('srm');
    });
  });

  describe('single-mode weapon passes through unchanged', () => {
    it('a weapon with no firingModes returns its default mode', () => {
      const sel = selectWeaponMode(singleModeWeapon(), ctx(), true);
      expect(sel.modeId).toBe('default');
      expect(sel.effectiveDamage).toBe(5);
      expect(sel.effectiveHeat).toBe(3);
    });

    it('mode selection disabled forces the default mode on a multi-mode weapon', () => {
      // weaponModeSelection = false (the Green/Regular inert path).
      const sel = selectWeaponMode(ultraWeapon(), ctx(), false);
      expect(sel.modeId).toBe('Direct');
    });
  });

  describe('determinism — pure function of its arguments', () => {
    it('repeated calls with identical arguments are identical', () => {
      const a = selectWeaponMode(ultraWeapon(), ctx(), true);
      const b = selectWeaponMode(ultraWeapon(), ctx(), true);
      expect(a).toEqual(b);
    });
  });
});
