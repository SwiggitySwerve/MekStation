/**
 * Focused tests for CJ-2 & Seam 4 live critical-slot weapon legality and
 * legacy name-only policy separation.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TWGameManager.java:20885-20906`: a critical hit damages only `cs.getMount()`.
 * - `Mounted.java:763-771`: `!destroyed && !missing && !jammed`.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  buildWeaponLookupFromCatalogFiles,
  hydrateAIWeaponsFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
} from '@/simulation/runner/UnitHydration';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import {
  analyzeLegacyNameOnlyWeaponEntries,
  applyLiveWeaponLegalityToWeapons,
  evaluateInitialAttackLiveLegality,
  filterLiveLegalWeaponAttacks,
  getLiveWeaponLegality,
  getManifestWeaponCriticalStatus,
  isWeaponLocationDestroyed,
} from '@/utils/gameplay/attackLegality';
import { applyEvent } from '@/utils/gameplay/gameState';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

const weaponLookup = buildWeaponLookupFromCatalogFiles(
  WEAPON_CATALOG_FILES as readonly { items?: readonly unknown[] }[],
);

function makeLaser(id: string, location: string): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location,
  };
}

function makeLargeLaser(id: string, location: string): IWeapon {
  return {
    id,
    name: 'Large Laser',
    shortRange: 5,
    mediumRange: 10,
    longRange: 15,
    damage: 8,
    heat: 8,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
    location,
  };
}

describe('CJ-2 live critical-slot legality and sibling preservation', () => {
  it('validates exact criticalSlotManifest destroyed/missing status per weaponId without losing healthy siblings', () => {
    const mlCt5 = makeLaser('medium-laser-5', 'center_torso');
    const mlCt6 = makeLaser('medium-laser-6', 'center_torso');
    const manifest: CriticalSlotManifest = {
      center_torso: [
        {
          slotIndex: 10,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'medium-laser-5',
          destroyed: true,
        },
        {
          slotIndex: 11,
          componentType: 'weapon',
          componentName: 'Medium Laser',
          weaponId: 'medium-laser-6',
          destroyed: false,
        },
      ],
    };
    const unit = {
      ...createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      criticalSlotManifest: manifest,
    };

    expect(getLiveWeaponLegality(mlCt5, unit)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'critical_destroyed',
        weaponId: 'medium-laser-5',
      }),
    );
    expect(getLiveWeaponLegality(mlCt6, unit)).toEqual({ legal: true });

    const projected = applyLiveWeaponLegalityToWeapons(unit, [mlCt5, mlCt6]);
    expect(projected.map((w) => [w.id, w.destroyed])).toEqual([
      ['medium-laser-5', true],
      ['medium-laser-6', false],
    ]);
  });

  it('destroys a multi-slot mount when any one of its manifest slots is hit while keeping intact multi-slot sibling legal', () => {
    const ll1 = makeLargeLaser('large-laser-1', 'right_arm');
    const ll2 = makeLargeLaser('large-laser-2', 'right_arm');
    const manifest: CriticalSlotManifest = {
      right_arm: [
        {
          slotIndex: 3,
          componentType: 'weapon',
          componentName: 'Large Laser',
          weaponId: 'large-laser-1',
          destroyed: false,
        },
        {
          slotIndex: 4,
          componentType: 'weapon',
          componentName: 'Large Laser',
          weaponId: 'large-laser-1',
          destroyed: true,
        },
        {
          slotIndex: 5,
          componentType: 'weapon',
          componentName: 'Large Laser',
          weaponId: 'large-laser-2',
          destroyed: false,
        },
        {
          slotIndex: 6,
          componentType: 'weapon',
          componentName: 'Large Laser',
          weaponId: 'large-laser-2',
          destroyed: false,
        },
      ],
    };
    const unit = {
      ...createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      criticalSlotManifest: manifest,
    };

    expect(getLiveWeaponLegality(ll1, unit)).toEqual(
      expect.objectContaining({
        legal: false,
        reason: 'WeaponDestroyed',
        cause: 'critical_destroyed',
      }),
    );
    expect(getLiveWeaponLegality(ll2, unit)).toEqual({ legal: true });
  });

  it('resolves destroyed location from criticalSlotManifest when weapon.location and weaponLocationById are absent', () => {
    const unit = {
      ...createMinimalUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      destroyedLocations: ['right_arm'],
      criticalSlotManifest: {
        right_arm: [
          {
            slotIndex: 5,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            weaponId: 'medium-laser-1',
            destroyed: false,
          },
        ],
      },
    };

    expect(isWeaponLocationDestroyed({ id: 'medium-laser-1' }, unit)).toBe(
      'right_arm',
    );
    expect(
      isWeaponLocationDestroyed({ id: 'unlocated-other' }, unit),
    ).toBeUndefined();
  });

  it('consumes a single legacy name-only weaponsDestroyed entry against at most one sibling mount', () => {
    const lasers = [
      makeLaser('ml-0', 'left_arm'),
      makeLaser('ml-1', 'right_arm'),
      makeLaser('ml-2', 'right_torso'),
      makeLaser('ml-3', 'right_torso'),
    ];
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });
    const legacyOneHit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['Medium Laser'],
      },
    };

    // Projection destroys 1 mount, keeping 3 healthy siblings intact.
    const projected = applyLiveWeaponLegalityToWeapons(legacyOneHit, lasers);
    expect(projected.filter((w) => w.destroyed).map((w) => w.id)).toEqual([
      'ml-0',
    ]);
    expect(projected.filter((w) => !w.destroyed).map((w) => w.id)).toEqual([
      'ml-1',
      'ml-2',
      'ml-3',
    ]);

    // Filter keeps healthy siblings when filtering a volley.
    const volley = buildWeaponAttacks(['ml-0', 'ml-1', 'ml-2', 'ml-3'], lasers);
    expect(
      filterLiveLegalWeaponAttacks(volley, legacyOneHit).map((w) => w.weaponId),
    ).toEqual(['ml-1', 'ml-2', 'ml-3']);

    // Initial attack legality allows firing an intact sibling ml-1 alone.
    const target = createMinimalUnitState('e1', GameSide.Opponent, {
      q: 2,
      r: 0,
    });
    const fakeSession = {
      currentState: { turn: 1 },
      events: [],
    } as unknown as Parameters<
      typeof evaluateInitialAttackLiveLegality
    >[0]['session'];
    expect(
      evaluateInitialAttackLiveLegality({
        session: fakeSession,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: ['ml-1'],
        unitWeapons: lasers,
        weaponAttacks: buildWeaponAttacks(['ml-1'], lasers),
        attackerUnit: legacyOneHit,
        targetUnit: target,
      }),
    ).toBeUndefined();
  });

  it('avoids double-killing healthy siblings when manifest already identifies the destroyed mount for a legacy name-only entry', () => {
    const mlCt5 = makeLaser('medium-laser-5', 'center_torso');
    const mlCt6 = makeLaser('medium-laser-6', 'center_torso');
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });
    const unit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['Medium Laser'],
      },
      criticalSlotManifest: {
        center_torso: [
          {
            slotIndex: 10,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            weaponId: 'medium-laser-5',
            destroyed: true,
          },
          {
            slotIndex: 11,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            weaponId: 'medium-laser-6',
            destroyed: false,
          },
        ],
      },
    };

    // Single-weapon 2-arg call (no roster argument!) still knows slot 10 explains
    // the 1 legacy 'Medium Laser' entry, so mlCt6 stays legal!
    expect(getLiveWeaponLegality(mlCt5, unit).legal).toBe(false);
    expect(getLiveWeaponLegality(mlCt6, unit)).toEqual({ legal: true });
  });

  it('treats missing manifest slots as destroyed while preserving Playtest 3 first-crit non-destroyed slots', () => {
    const ml5 = makeLaser('medium-laser-5', 'center_torso');
    const ml6 = makeLaser('medium-laser-6', 'center_torso');
    const ac20: IWeapon = {
      ...ml5,
      id: 'ac-20-4',
      name: 'Autocannon/20',
      location: 'right_torso',
    };
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });
    const unit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        playtestAutocannonFirstCrits: ['ac-20-4'],
      },
      criticalSlotManifest: {
        center_torso: [
          {
            slotIndex: 10,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            weaponId: 'medium-laser-5',
            destroyed: false,
            missing: true,
          },
          {
            slotIndex: 11,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            weaponId: 'medium-laser-6',
            destroyed: false,
          },
        ],
        right_torso: [
          {
            slotIndex: 0,
            componentType: 'weapon' as const,
            componentName: 'Autocannon/20',
            weaponId: 'ac-20-4',
            destroyed: false,
          },
        ],
      },
    };

    expect(
      getManifestWeaponCriticalStatus(
        'medium-laser-5',
        unit.criticalSlotManifest,
      ),
    ).toEqual({
      matchedSlotCount: 1,
      destroyedSlotCount: 1,
      destroyed: true,
      locations: ['center_torso'],
    });
    expect(getLiveWeaponLegality(ml5, unit).legal).toBe(false);
    expect(getLiveWeaponLegality(ml6, unit)).toEqual({ legal: true });
    expect(getLiveWeaponLegality(ac20, unit)).toEqual({ legal: true });
  });

  it('prefers destroyed locations and destroyed name-only manifest slots when budgeting legacy entries', () => {
    const mlRa = makeLaser('ml-ra', 'right_arm');
    const mlLa = makeLaser('ml-la', 'left_arm');
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });

    // Legacy 'Medium Laser' + destroyed left_arm -> consumes budget on ml-la,
    // leaving intact ml-ra legal!
    const unitWithDestroyedLa = {
      ...baseUnit,
      destroyedLocations: ['left_arm'],
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['Medium Laser'],
      },
    };
    const projectedLoc = applyLiveWeaponLegalityToWeapons(unitWithDestroyedLa, [
      mlRa,
      mlLa,
    ]);
    expect(projectedLoc.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-ra', false],
      ['ml-la', true],
    ]);

    // Legacy 'Medium Laser' + un-ID'd destroyed manifest slot in left_arm ->
    // consumes budget on ml-la, keeping ml-ra legal!
    const unitWithNameOnlySlot = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['Medium Laser'],
      },
      criticalSlotManifest: {
        left_arm: [
          {
            slotIndex: 5,
            componentType: 'weapon' as const,
            componentName: 'Medium Laser',
            destroyed: true,
          },
        ],
      },
    };
    const projectedSlot = applyLiveWeaponLegalityToWeapons(
      unitWithNameOnlySlot,
      [mlRa, mlLa],
    );
    expect(projectedSlot.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-ra', false],
      ['ml-la', true],
    ]);
  });

  it('explicitly distinguishes counted-budget, unambiguous-only, exact-id-only, and legacy-broadcast policies', () => {
    const ml0 = makeLaser('ml-0', 'left_arm');
    const ml1 = makeLaser('ml-1', 'right_arm');
    const ml2 = makeLaser('ml-2', 'center_torso');
    const ac20: IWeapon = {
      ...ml0,
      id: 'ac-20-1',
      name: 'AC/20',
      location: 'right_torso',
    };
    const roster = [ml0, ml1, ml2, ac20];
    const baseUnit = createMinimalUnitState('p1', GameSide.Player, {
      q: 0,
      r: 0,
    });
    const unit = {
      ...baseUnit,
      componentDamage: {
        ...baseUnit.componentDamage!,
        weaponsDestroyed: ['Medium Laser', 'Medium Laser', 'AC/20'],
      },
      destroyedEquipment: ['Medium Laser'],
    };

    const analysis = analyzeLegacyNameOnlyWeaponEntries({
      entries: unit.componentDamage.weaponsDestroyed,
      roster,
    });
    expect(analysis.exactWeaponIds.size).toBe(0);
    expect(analysis.nameOnlyCounts.get('Medium Laser')).toBe(2);
    expect(analysis.nameOnlyCounts.get('AC/20')).toBe(1);
    expect(analysis.ambiguousNames.has('Medium Laser')).toBe(true);
    expect(analysis.ambiguousNames.has('AC/20')).toBe(false);

    // counted-budget: 2 legacy Medium Laser entries disable 2 of 3; unique AC/20 disabled.
    const counted = applyLiveWeaponLegalityToWeapons(unit, roster, {
      legacyNameOnlyPolicy: 'counted-budget',
    });
    expect(counted.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-0', true],
      ['ml-1', true],
      ['ml-2', false],
      ['ac-20-1', true],
    ]);

    // unambiguous-only: refuses to guess which Medium Laser sibling was hit,
    // while still disabling the unambiguous unique AC/20!
    const unambiguous = applyLiveWeaponLegalityToWeapons(unit, roster, {
      legacyNameOnlyPolicy: 'unambiguous-only',
    });
    expect(unambiguous.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-0', false],
      ['ml-1', false],
      ['ml-2', false],
      ['ac-20-1', true],
    ]);
    // Without a roster or manifest, unambiguous-only refuses to guess.
    expect(
      getLiveWeaponLegality(ac20, unit, {
        legacyNameOnlyPolicy: 'unambiguous-only',
      }),
    ).toEqual({ legal: true });

    // exact-id-only: ignores all name-only entries (even unique AC/20).
    const exactOnly = applyLiveWeaponLegalityToWeapons(unit, roster, {
      legacyNameOnlyPolicy: 'exact-id-only',
    });
    expect(exactOnly.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-0', false],
      ['ml-1', false],
      ['ml-2', false],
      ['ac-20-1', false],
    ]);

    // legacy-broadcast: destroys every Medium Laser mount (pre-CJ-2 behavior).
    const broadcast = applyLiveWeaponLegalityToWeapons(unit, roster, {
      legacyNameOnlyPolicy: 'legacy-broadcast',
    });
    expect(broadcast.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-0', true],
      ['ml-1', true],
      ['ml-2', true],
      ['ac-20-1', true],
    ]);

    // destroyedEquipment obeys the same counted-budget policy (1 entry -> 1 mount).
    const equipOnlyUnit = {
      ...baseUnit,
      destroyedEquipment: ['Medium Laser'],
    };
    const projectedEquip = applyLiveWeaponLegalityToWeapons(equipOnlyUnit, [
      ml0,
      ml1,
      ml2,
    ]);
    expect(projectedEquip.map((w) => [w.id, w.destroyed])).toEqual([
      ['ml-0', true],
      ['ml-1', false],
      ['ml-2', false],
    ]);
  });

  it('end-to-end Atlas AS7-D CT crits destroy slot 10 (medium-laser-5) then slot 11 (medium-laser-6) independently', async () => {
    const service = getNodeCanonicalUnitService();
    const atlas = await service.getById('atlas-as7-d');
    expect(atlas).not.toBeNull();
    if (!atlas) return;

    const aiWeapons = hydrateAIWeaponsFromFullUnit(atlas, weaponLookup);
    const manifest = hydrateCriticalSlotManifestFromFullUnit(atlas, aiWeapons);
    expect(manifest).toBeDefined();

    const baseUnit = {
      ...createMinimalUnitState('atlas-1', GameSide.Player, { q: 0, r: 0 }),
      criticalSlotManifest: manifest,
    };
    let state = {
      id: 'g1',
      turn: 1,
      phase: GamePhase.WeaponAttack,
      units: { 'atlas-1': baseUnit },
    } as unknown as Parameters<typeof applyEvent>[0];

    // Hit CT slot 10 -> medium-laser-5 only.
    const slot10 = manifest!.center_torso.find((s) => s.slotIndex === 10)!;
    state = applyEvent(state, {
      id: 'evt-1',
      gameId: 'g1',
      sequence: 1,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      type: GameEventType.CriticalHitResolved,
      timestamp: '1970-01-01T00:00:00.000Z',
      payload: {
        unitId: 'atlas-1',
        location: 'center_torso',
        slotIndex: slot10.slotIndex,
        componentType: slot10.componentType,
        componentName: slot10.componentName,
        effect: 'Weapon destroyed',
        destroyed: true,
        weaponId: slot10.weaponId,
      },
    });

    const afterHit1 = applyLiveWeaponLegalityToWeapons(
      state.units['atlas-1'],
      aiWeapons,
    );
    expect(
      afterHit1
        .filter((w) => w.name === 'Medium Laser')
        .map((w) => [w.id, w.destroyed]),
    ).toEqual([
      ['medium-laser-0', false],
      ['medium-laser-1', false],
      ['medium-laser-5', true],
      ['medium-laser-6', false],
    ]);

    // Hit CT slot 11 -> medium-laser-6 now destroyed too; arm lasers stay healthy.
    const slot11 = manifest!.center_torso.find((s) => s.slotIndex === 11)!;
    state = applyEvent(state, {
      id: 'evt-2',
      gameId: 'g1',
      sequence: 2,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      type: GameEventType.CriticalHitResolved,
      timestamp: '1970-01-01T00:00:00.000Z',
      payload: {
        unitId: 'atlas-1',
        location: 'center_torso',
        slotIndex: slot11.slotIndex,
        componentType: slot11.componentType,
        componentName: slot11.componentName,
        effect: 'Weapon destroyed',
        destroyed: true,
        weaponId: slot11.weaponId,
      },
    });

    const afterHit2 = applyLiveWeaponLegalityToWeapons(
      state.units['atlas-1'],
      aiWeapons,
    );
    expect(
      afterHit2
        .filter((w) => w.name === 'Medium Laser')
        .map((w) => [w.id, w.destroyed]),
    ).toEqual([
      ['medium-laser-0', false],
      ['medium-laser-1', false],
      ['medium-laser-5', true],
      ['medium-laser-6', true],
    ]);
  });
});
