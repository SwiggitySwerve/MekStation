/**
 * Phase 2 follow-through tests for pure, stateless critical-slot weapon
 * identity binding across the real hydration boundary (`UnitHydrationCriticalSlots.ts`),
 * explicit per-slot classification (`UnitHydrationCriticalSlotClassification.ts`),
 * and deterministic direct singular lookups (`criticalSlotWeaponIdentity.ts`).
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `CriticalSlot.java:216-218` (`getMount()`): each critical slot references a
 *   specific `Mounted<?>` instance.
 * - `MtfFile.java:1001-1003,1132-1134,1145-1148`: slot order allocates distinct
 *   mounts per install; combined `|` slots apply only to ammo or heat sinks.
 * - `Mek.java:3486-3492,3519-3523,7167-7169`: SuperHeavy (`weight > 100`)
 *   halves weapon critical slots rounding up (`Math.ceil(reqSlots / 2.0)`).
 * - `TWGameManager.java:20885-20906`: critical hits apply only to `cs.getMount()`.
 */

import { describe, expect, it } from '@jest/globals';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IWeapon } from '@/simulation/ai/types';
import type { AmmoLookup } from '@/simulation/runner/UnitHydrationTypes';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { resolveSingularCriticalSlotWeaponBinding } from '@/simulation/runner/criticalSlotWeaponIdentity';
import {
  defaultCatalogAmmoLookup,
  hydrateCriticalSlotManifestFromFullUnit,
} from '@/simulation/runner/UnitHydration';
import { classifyCriticalSlotComponent } from '@/simulation/runner/UnitHydrationCriticalSlotClassification';
import { FiringArc } from '@/types/gameplay';

function makeWeapon(
  overrides: Partial<IWeapon> & Pick<IWeapon, 'id' | 'name'>,
): IWeapon {
  return {
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location: 'CENTER_TORSO',
    ...overrides,
  };
}

describe('Phase 2 pure location-level critical-slot weapon binding', () => {
  it('stays pure after an interrupted mid-location hydration throw with shared aiWeapons', async () => {
    const atlas = catalogUnitById('atlas-as7-d');
    expect(atlas).not.toBeNull();
    if (!atlas) return;

    const aiWeapons = adaptUnitFromData(atlas).weapons;
    const ctOnlyWithInterveningAmmo = {
      ...atlas,
      criticalSlots: {
        CENTER_TORSO: [
          'Fusion Engine',
          'Fusion Engine',
          'Fusion Engine',
          'Gyro',
          'Gyro',
          'Gyro',
          'Gyro',
          'Fusion Engine',
          'Fusion Engine',
          'Fusion Engine',
          'Medium Laser (R)',
          'IS Ammo LRM-20',
          'Medium Laser (R)',
        ],
      },
    } as unknown as IFullUnit;

    const baseline = hydrateCriticalSlotManifestFromFullUnit(
      ctOnlyWithInterveningAmmo,
      aiWeapons,
    );
    const baselineWeaponIds = (baseline?.center_torso ?? [])
      .filter((slot) => slot.componentType === 'weapon')
      .map((slot) => [slot.slotIndex, slot.weaponId]);
    expect(baselineWeaponIds).toEqual([
      [10, 'atlas-as7-d-medium-laser-3'],
      [12, 'atlas-as7-d-medium-laser-4'],
    ]);

    // Interrupt hydration right after slot 10 (the first Medium Laser) via the
    // real ammoLookup boundary. Any hidden mutable scan cursor would retain
    // consumed=1 for CENTER_TORSO and corrupt the next identical hydration.
    const throwingAmmoLookup: AmmoLookup = () => {
      throw new Error('simulated mid-location ammoLookup failure');
    };
    expect(() =>
      hydrateCriticalSlotManifestFromFullUnit(
        ctOnlyWithInterveningAmmo,
        aiWeapons,
        throwingAmmoLookup,
      ),
    ).toThrow('simulated mid-location ammoLookup failure');

    const afterInterrupt = hydrateCriticalSlotManifestFromFullUnit(
      ctOnlyWithInterveningAmmo,
      aiWeapons,
    );
    expect(afterInterrupt).toStrictEqual(baseline);
  });

  it('stays pure under interleaved re-entrant hydration calls sharing the same aiWeapons', async () => {
    const hunchback = catalogUnitById('hunchback-hbk-4p');
    expect(hunchback).not.toBeNull();
    if (!hunchback) return;

    const aiWeapons = adaptUnitFromData(hunchback).weapons;
    const rtExpected = aiWeapons
      .filter((w) => w.location === 'RIGHT_TORSO')
      .map((w) => w.id);
    expect(rtExpected).toHaveLength(6);

    const rtInterleavedUnit = {
      ...hunchback,
      criticalSlots: {
        RIGHT_TORSO: [
          'Medium Laser',
          'Medium Laser',
          'IS Ammo SRM-6',
          'Medium Laser',
          'Medium Laser',
          'Medium Laser',
          'Medium Laser',
        ],
      },
    } as unknown as IFullUnit;

    const realAmmoLookup = defaultCatalogAmmoLookup();
    const baseline = hydrateCriticalSlotManifestFromFullUnit(
      rtInterleavedUnit,
      aiWeapons,
      realAmmoLookup,
    );

    let nestedManifest: ReturnType<
      typeof hydrateCriticalSlotManifestFromFullUnit
    >;
    let reentered = false;
    const reentrantAmmoLookup: AmmoLookup = (query) => {
      if (!reentered) {
        reentered = true;
        nestedManifest = hydrateCriticalSlotManifestFromFullUnit(
          rtInterleavedUnit,
          aiWeapons,
          realAmmoLookup,
        );
      }
      return realAmmoLookup(query);
    };

    const outerManifest = hydrateCriticalSlotManifestFromFullUnit(
      rtInterleavedUnit,
      aiWeapons,
      reentrantAmmoLookup,
    );

    expect(reentered).toBe(true);
    expect(nestedManifest).toStrictEqual(baseline);
    expect(outerManifest).toStrictEqual(baseline);
    expect(
      (outerManifest?.right_torso ?? [])
        .filter((slot) => slot.componentType === 'weapon')
        .map((slot) => slot.weaponId),
    ).toEqual(rtExpected);
  });

  it('hydrates Ares ARS-V1 Zeus SuperHeavy half-crit repeated weapons via hydrateCriticalSlotManifestFromFullUnit without ammo/special orphans', async () => {
    const ares = catalogUnitById('ares-ars-v1-zeus');
    expect(ares).not.toBeNull();
    if (!ares) return;

    const aiWeapons = adaptUnitFromData(ares).weapons;
    const laErPpcs = aiWeapons
      .filter((w) => w.location === 'LEFT_ARM' && w.id.includes('-er-ppc-'))
      .map((w) => w.id);
    const raStreakSrm6s = aiWeapons
      .filter(
        (w) => w.location === 'RIGHT_ARM' && w.id.includes('-streak-srm-6-'),
      )
      .map((w) => w.id);
    expect(laErPpcs).toHaveLength(2);
    expect(raStreakSrm6s).toHaveLength(3);

    const manifest = hydrateCriticalSlotManifestFromFullUnit(ares, aiWeapons);
    expect(manifest).toBeDefined();

    const laWeaponSlots = (manifest?.left_arm ?? []).filter(
      (slot) => slot.componentType === 'weapon',
    );
    expect(
      laWeaponSlots.map((slot) => [slot.slotIndex, slot.weaponId]),
    ).toEqual([
      [8, laErPpcs[0]],
      [9, laErPpcs[1]],
    ]);

    const raWeaponSlots = (manifest?.right_arm ?? []).filter(
      (slot) => slot.componentType === 'weapon',
    );
    expect(
      raWeaponSlots.map((slot) => [slot.slotIndex, slot.weaponId]),
    ).toEqual([
      [4, raStreakSrm6s[0]],
      [5, raStreakSrm6s[1]],
      [6, raStreakSrm6s[2]],
    ]);

    // Combined SuperHeavy ammo slots and CASE II stay cleanly classified as ammo/equipment.
    expect(
      (manifest?.right_arm ?? [])
        .filter((slot) => slot.slotIndex === 7 || slot.slotIndex === 8)
        .map((slot) => slot.componentType),
    ).toEqual(['ammo', 'ammo']);
    expect(
      (manifest?.right_arm ?? []).find((slot) => slot.slotIndex === 9)
        ?.componentType,
    ).toBe('equipment');
  });

  it('keeps direct singular lookups deterministic and refuses to guess ambiguous identities', () => {
    const ml0 = makeWeapon({ id: 'medium-laser-0', name: 'Medium Laser' });
    const ml1 = makeWeapon({ id: 'medium-laser-1', name: 'Medium Laser' });
    const repeated = [ml0, ml1];

    // Repeated ambiguous singular calls return undefined every time (no guessing, no cursor drift).
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
      )?.weapon,
    ).toBeUndefined();
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
      )?.weapon,
    ).toBeUndefined();
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
      )?.weapon,
    ).toBeUndefined();

    // Direct singular classification keeps componentType:'weapon' without inventing weaponId.
    const c1 = classifyCriticalSlotComponent(
      'Medium Laser',
      'CENTER_TORSO',
      repeated,
    );
    const c2 = classifyCriticalSlotComponent(
      'Medium Laser',
      'CENTER_TORSO',
      repeated,
    );
    expect(c1).toEqual({ componentType: 'weapon' });
    expect(c2).toEqual({ componentType: 'weapon' });

    // Explicit occurrenceIndex remains deterministic and pure.
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
        {
          occurrenceIndex: 0,
        },
      )?.weapon?.id,
    ).toBe('medium-laser-0');
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
        {
          occurrenceIndex: 1,
        },
      )?.weapon?.id,
    ).toBe('medium-laser-1');
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser',
        'CENTER_TORSO',
        repeated,
        {
          occurrenceIndex: 2,
        },
      )?.weapon,
    ).toBeUndefined();

    // Unambiguous single mount and front-vs-rear arc disambiguation still resolve directly.
    expect(
      resolveSingularCriticalSlotWeaponBinding('Medium Laser', 'CENTER_TORSO', [
        ml0,
      ])?.weapon?.id,
    ).toBe('medium-laser-0');
    const frontLaser = makeWeapon({
      id: 'medium-laser-0',
      name: 'Medium Laser',
      mountingArc: FiringArc.Front,
      mountingArcs: [FiringArc.Front],
    });
    const rearLaser = makeWeapon({
      id: 'medium-laser-1',
      name: 'Medium Laser',
      mountingArc: FiringArc.Rear,
      mountingArcs: [FiringArc.Rear],
    });
    expect(
      resolveSingularCriticalSlotWeaponBinding(
        'Medium Laser (R)',
        'CENTER_TORSO',
        [frontLaser, rearLaser],
      )?.weapon?.id,
    ).toBe('medium-laser-1');
    expect(
      classifyCriticalSlotComponent('Medium Laser', 'CENTER_TORSO', [
        frontLaser,
        rearLaser,
      ]),
    ).toEqual({ componentType: 'weapon', weaponId: 'medium-laser-0' });
  });

  it('preserves genuinely unknowable weapon identities and avoids new orphans from ammo/special slots during hydration', () => {
    const customA = makeWeapon({
      id: 'synthetic-beam-0',
      name: 'Synthetic Beam',
      location: 'RIGHT_TORSO',
    });
    const customB = makeWeapon({
      id: 'synthetic-beam-1',
      name: 'Synthetic Beam',
      location: 'RIGHT_TORSO',
    });

    // Uneven unknown-size synthetic slots -> weapon slots without guessed weaponId.
    const unevenUnit = {
      unitType: 'BattleMech',
      tonnage: 50,
      criticalSlots: {
        RIGHT_TORSO: [
          'Synthetic Beam',
          'IS Ammo LRM-20',
          'Synthetic Beam',
          'ISArtemisIV',
          'Synthetic Beam',
        ],
      },
    } as unknown as IFullUnit;

    const unevenManifest = hydrateCriticalSlotManifestFromFullUnit(unevenUnit, [
      customA,
      customB,
    ]);
    const unevenRt = unevenManifest?.right_torso ?? [];
    expect(
      unevenRt
        .filter(
          (s) => s.slotIndex === 0 || s.slotIndex === 2 || s.slotIndex === 4,
        )
        .map((s) => ({
          slotIndex: s.slotIndex,
          componentType: s.componentType,
          weaponId: s.weaponId,
        })),
    ).toEqual([
      { slotIndex: 0, componentType: 'weapon', weaponId: undefined },
      { slotIndex: 2, componentType: 'weapon', weaponId: undefined },
      { slotIndex: 4, componentType: 'weapon', weaponId: undefined },
    ]);
    expect(unevenRt.find((s) => s.slotIndex === 1)?.componentType).toBe('ammo');
    expect(unevenRt.find((s) => s.slotIndex === 3)?.componentType).toBe(
      'equipment',
    );

    // Even synthetic slots + interleaved ammo/special slots bind cleanly without orphans.
    const evenUnit = {
      unitType: 'BattleMech',
      tonnage: 50,
      criticalSlots: {
        RIGHT_TORSO: [
          'Synthetic Beam',
          'Synthetic Beam',
          'Synthetic Beam Ammo',
          'Heat Sink',
          'Jump Jet',
          'RISC Laser Pulse Module',
          'ISBlueShieldParticleFieldDamper',
          'Synthetic Beam',
          'Synthetic Beam',
        ],
      },
    } as unknown as IFullUnit;

    const evenManifest = hydrateCriticalSlotManifestFromFullUnit(evenUnit, [
      customA,
      customB,
    ]);
    const evenRt = evenManifest?.right_torso ?? [];
    expect(
      evenRt
        .filter((s) => s.componentType === 'weapon')
        .map((s) => [s.slotIndex, s.weaponId]),
    ).toEqual([
      [0, 'synthetic-beam-0'],
      [1, 'synthetic-beam-0'],
      [7, 'synthetic-beam-1'],
      [8, 'synthetic-beam-1'],
    ]);
    expect(evenRt.find((s) => s.slotIndex === 2)?.componentType).toBe('ammo');
    expect(evenRt.find((s) => s.slotIndex === 3)?.componentType).toBe(
      'heat_sink',
    );
    expect(evenRt.find((s) => s.slotIndex === 4)?.componentType).toBe(
      'jump_jet',
    );
    expect(evenRt.find((s) => s.slotIndex === 5)?.componentType).toBe(
      'equipment',
    );
    expect(evenRt.find((s) => s.slotIndex === 6)?.componentType).toBe(
      'equipment',
    );
  });

  it('binds interleaved forward and rear repeated installs in one location via hydrateCriticalSlotManifestFromFullUnit', () => {
    const front0 = makeWeapon({
      id: 'medium-laser-0',
      name: 'Medium Laser',
      location: 'CENTER_TORSO',
      mountingArc: FiringArc.Front,
      mountingArcs: [FiringArc.Front],
    });
    const front1 = makeWeapon({
      ...front0,
      id: 'medium-laser-1',
    });
    const rear0 = makeWeapon({
      id: 'medium-laser-2',
      name: 'Medium Laser',
      location: 'CENTER_TORSO',
      mountingArc: FiringArc.Rear,
      mountingArcs: [FiringArc.Rear],
    });
    const rear1 = makeWeapon({
      ...rear0,
      id: 'medium-laser-3',
    });

    const unit = {
      unitType: 'BattleMech',
      tonnage: 75,
      criticalSlots: {
        CENTER_TORSO: [
          'Medium Laser',
          'Medium Laser (R)',
          'Medium Laser',
          'Medium Laser (R)',
        ],
      },
    } as unknown as IFullUnit;

    const manifest = hydrateCriticalSlotManifestFromFullUnit(unit, [
      front0,
      front1,
      rear0,
      rear1,
    ]);
    expect(
      (manifest?.center_torso ?? [])
        .filter((s) => s.componentType === 'weapon')
        .map((s) => [s.slotIndex, s.weaponId]),
    ).toEqual([
      [0, 'medium-laser-0'],
      [1, 'medium-laser-2'],
      [2, 'medium-laser-1'],
      [3, 'medium-laser-3'],
    ]);
  });

  it('respects SuperHeavy vs standard tonnage thresholds for odd-slot weapons and preserves excess slots as unknowable weapons', () => {
    const ppc0 = makeWeapon({
      id: 'er-ppc-0',
      name: 'ER PPC',
      location: 'LEFT_ARM',
    });
    const ppc1 = makeWeapon({ ...ppc0, id: 'er-ppc-1' });

    // SuperHeavy (> 100t): IS ER PPC (3 crits) halves rounding up to 2 crits per install.
    const superHeavyUnit = {
      unitType: 'BattleMech',
      tonnage: 135,
      criticalSlots: {
        LEFT_ARM: ['ER PPC', 'ER PPC', 'ER PPC', 'ER PPC'],
      },
    } as unknown as IFullUnit;
    const superHeavyManifest = hydrateCriticalSlotManifestFromFullUnit(
      superHeavyUnit,
      [ppc0, ppc1],
    );
    expect(
      (superHeavyManifest?.left_arm ?? [])
        .filter((s) => s.componentType === 'weapon')
        .map((s) => [s.slotIndex, s.weaponId]),
    ).toEqual([
      [0, 'er-ppc-0'],
      [1, 'er-ppc-0'],
      [2, 'er-ppc-1'],
      [3, 'er-ppc-1'],
    ]);

    // Standard (<= 100t): 4 partial slots of 3-crit IS ER PPC keep 3 slots on ppc0 and 1 on ppc1.
    const standardUnit = {
      unitType: 'BattleMech',
      tonnage: 100,
      criticalSlots: {
        LEFT_ARM: ['ER PPC', 'ER PPC', 'ER PPC', 'ER PPC'],
      },
    } as unknown as IFullUnit;
    const standardManifest = hydrateCriticalSlotManifestFromFullUnit(
      standardUnit,
      [ppc0, ppc1],
    );
    expect(
      (standardManifest?.left_arm ?? [])
        .filter((s) => s.componentType === 'weapon')
        .map((s) => [s.slotIndex, s.weaponId]),
    ).toEqual([
      [0, 'er-ppc-0'],
      [1, 'er-ppc-0'],
      [2, 'er-ppc-0'],
      [3, 'er-ppc-1'],
    ]);

    // Excess slot beyond 2x 1-slot Medium Lasers stays componentType:'weapon' with weaponId:undefined.
    const ml0 = makeWeapon({
      id: 'medium-laser-0',
      name: 'Medium Laser',
      location: 'RIGHT_TORSO',
    });
    const ml1 = makeWeapon({ ...ml0, id: 'medium-laser-1' });
    const excessUnit = {
      unitType: 'BattleMech',
      tonnage: 50,
      criticalSlots: {
        RIGHT_TORSO: ['Medium Laser', 'Medium Laser', 'Medium Laser'],
      },
    } as unknown as IFullUnit;
    const excessManifest = hydrateCriticalSlotManifestFromFullUnit(excessUnit, [
      ml0,
      ml1,
    ]);
    expect(
      (excessManifest?.right_torso ?? [])
        .filter((s) => s.componentType === 'weapon')
        .map((s) => ({ slotIndex: s.slotIndex, weaponId: s.weaponId })),
    ).toEqual([
      { slotIndex: 0, weaponId: 'medium-laser-0' },
      { slotIndex: 1, weaponId: 'medium-laser-1' },
      { slotIndex: 2, weaponId: undefined },
    ]);
  });

  it('never lets excluded ammo or pre-weapon special slots consume weapon binding occurrences', () => {
    // Adversarial fixture: weapon whose display name overlaps a pre-weapon special slot
    // or ammo text still cannot steal occurrences when non-weapon slots are excluded.
    const ammoLikeA = makeWeapon({
      id: 'jump-jet-0',
      name: 'Jump Jet',
      location: 'RIGHT_TORSO',
    });
    const ammoLikeB = makeWeapon({ ...ammoLikeA, id: 'jump-jet-1' });
    const unit = {
      unitType: 'BattleMech',
      tonnage: 50,
      criticalSlots: {
        RIGHT_TORSO: ['Jump Jet', 'IS Ammo LRM-20'],
      },
    } as unknown as IFullUnit;

    const manifest = hydrateCriticalSlotManifestFromFullUnit(unit, [
      ammoLikeA,
      ammoLikeB,
    ]);
    expect(
      (manifest?.right_torso ?? [])
        .filter((s) => s.slotIndex === 0 || s.slotIndex === 1)
        .map((s) => ({
          slotIndex: s.slotIndex,
          componentType: s.componentType,
          weaponId: s.weaponId,
        })),
    ).toEqual([
      { slotIndex: 0, componentType: 'jump_jet', weaponId: undefined },
      { slotIndex: 1, componentType: 'ammo', weaponId: undefined },
    ]);
  });
});
