/**
 * Focused tests for CJ-1 critical-slot weapon identity binding:
 * identical repeated installs in the same location, multi-slot installs,
 * rear-mount disambiguation, and deterministic re-hydration.
 *
 * Pinned MegaMek citations (`config/reference-policy/derivation.json`
 * `goalPins.megamek` = `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `CriticalSlot.java:216-218` (`getMount()`): each critical slot references a
 *   specific `Mounted<?>` instance.
 * - `MtfFile.java:1001-1003,1132-1134` & `Mek.java:3486-3492,3519-3523`: each
 *   repeated equipment install allocates its own critical slots in slot order.
 * - `TWGameManager.java:20885-20906`: hitting a slot damages only `cs.getMount()`.
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  bindCriticalSlotWeaponsForLocation,
  catalogCriticalSlotsForWeapon,
} from '@/simulation/runner/criticalSlotWeaponIdentity';
import {
  buildWeaponLookupFromCatalogFiles,
  criticalSlotsFromFullUnit,
  hydrateAIWeaponsFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
} from '@/simulation/runner/UnitHydration';
import { weaponForCriticalSlot } from '@/simulation/runner/UnitHydrationCriticalSlotSupport';
import { FiringArc } from '@/types/gameplay';
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';

const weaponLookup = buildWeaponLookupFromCatalogFiles(
  WEAPON_CATALOG_FILES as readonly { items?: readonly unknown[] }[],
);

describe('CJ-1 critical-slot weapon identity binding', () => {
  it('binds Atlas AS7-D CT repeated Medium Lasers to distinct stable weaponIds and re-hydrates identically', async () => {
    const service = getNodeCanonicalUnitService();
    const atlas = await service.getById('atlas-as7-d');
    expect(atlas).not.toBeNull();
    if (!atlas) return;

    const aiWeapons = hydrateAIWeaponsFromFullUnit(atlas, weaponLookup);
    const ctWeapons = aiWeapons.filter((w) => w.location === 'CENTER_TORSO');
    expect(ctWeapons.map((w) => w.id)).toEqual([
      'medium-laser-5',
      'medium-laser-6',
    ]);

    const manifest1 = hydrateCriticalSlotManifestFromFullUnit(atlas, aiWeapons);
    expect(manifest1).toBeDefined();
    const ctSlots1 = (manifest1?.center_torso ?? []).filter(
      (slot) => slot.componentType === 'weapon',
    );
    expect(ctSlots1.map((s) => [s.slotIndex, s.weaponId])).toEqual([
      [10, 'medium-laser-5'],
      [11, 'medium-laser-6'],
    ]);

    // Re-hydrating a second unit with the exact same shared `aiWeapons` array
    // (as in Atlas mirror runs) must produce an identical manifest.
    const manifest2 = hydrateCriticalSlotManifestFromFullUnit(atlas, aiWeapons);
    expect(manifest2).toStrictEqual(manifest1);
  });

  it('binds Hunchback HBK-4P RT six Medium Lasers to six distinct weaponIds', async () => {
    const service = getNodeCanonicalUnitService();
    const hunchback = await service.getById('hunchback-hbk-4p');
    expect(hunchback).not.toBeNull();
    if (!hunchback) return;

    const aiWeapons = hydrateAIWeaponsFromFullUnit(hunchback, weaponLookup);
    const rtExpected = aiWeapons
      .filter((w) => w.location === 'RIGHT_TORSO')
      .map((w) => w.id);
    expect(rtExpected).toHaveLength(6);

    const manifest = hydrateCriticalSlotManifestFromFullUnit(
      hunchback,
      aiWeapons,
    );
    const rtWeaponSlots = (manifest?.right_torso ?? []).filter(
      (slot) => slot.componentType === 'weapon',
    );
    expect(rtWeaponSlots.map((slot) => slot.weaponId)).toEqual(rtExpected);
  });

  it('binds Bellerophon BEL-1X RA multi-slot repeated Large Lasers (2 crits each) to distinct weaponIds', async () => {
    const service = getNodeCanonicalUnitService();
    const bellerophon = await service.getById('bellerophon-bel-1x');
    expect(bellerophon).not.toBeNull();
    if (!bellerophon) return;

    const aiWeapons = hydrateAIWeaponsFromFullUnit(bellerophon, weaponLookup);
    const raLargeLasers = aiWeapons.filter(
      (w) => w.location === 'RIGHT_ARM' && w.name === 'Large Laser',
    );
    expect(raLargeLasers).toHaveLength(2);

    const manifest = hydrateCriticalSlotManifestFromFullUnit(
      bellerophon,
      aiWeapons,
    );
    const raLargeLaserSlots = (manifest?.right_arm ?? []).filter(
      (slot) =>
        slot.componentType === 'weapon' && slot.componentName === 'Large Laser',
    );
    expect(raLargeLaserSlots.map((slot) => slot.weaponId)).toEqual([
      raLargeLasers[0].id,
      raLargeLasers[0].id,
      raLargeLasers[1].id,
      raLargeLasers[1].id,
    ]);
  });

  it('prefers front vs rear mounted sibling in the same location when rear arc metadata exists', () => {
    const frontLaser: IWeapon = {
      id: 'medium-laser-0',
      name: 'Medium Laser',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: 5,
      heat: 3,
      minRange: 0,
      ammoPerTon: -1,
      destroyed: false,
      location: 'CENTER_TORSO',
      mountingArc: FiringArc.Front,
      mountingArcs: [FiringArc.Front],
    };
    const rearLaser: IWeapon = {
      ...frontLaser,
      id: 'medium-laser-1',
      mountingArc: FiringArc.Rear,
      mountingArcs: [FiringArc.Rear],
    };

    expect(
      weaponForCriticalSlot('Medium Laser (R)', 'CENTER_TORSO', [
        frontLaser,
        rearLaser,
      ])?.id,
    ).toBe('medium-laser-1');
    expect(
      weaponForCriticalSlot('Medium Laser', 'CENTER_TORSO', [
        frontLaser,
        rearLaser,
      ])?.id,
    ).toBe('medium-laser-0');
  });

  it('distinguishes IS vs Clan catalog critical slot sizes and never invents sizes for unknown weapons', () => {
    expect(
      catalogCriticalSlotsForWeapon({ id: 'er-ppc-0', name: 'ER PPC' }),
    ).toBe(3);
    expect(
      catalogCriticalSlotsForWeapon({
        id: 'clan-er-ppc-0',
        name: 'ER PPC (Clan)',
      }),
    ).toBe(2);
    expect(
      catalogCriticalSlotsForWeapon({
        id: 'large-laser-0',
        name: 'Large Laser',
      }),
    ).toBe(2);
    expect(
      catalogCriticalSlotsForWeapon({
        id: 'medium-laser-0',
        name: 'Medium Laser',
      }),
    ).toBe(1);
    expect(
      catalogCriticalSlotsForWeapon({
        id: 'synthetic-beam-0',
        name: 'Synthetic Beam',
      }),
    ).toBeUndefined();
  });

  it('binds SuperHeavy half-crit repeated installs cleanly via bindCriticalSlotWeaponsForLocation', async () => {
    const service = getNodeCanonicalUnitService();
    const ares = await service.getById('ares-ars-v1-zeus');
    expect(ares).not.toBeNull();
    if (!ares) return;

    const aiWeapons = hydrateAIWeaponsFromFullUnit(ares, weaponLookup);
    const critSlots = criticalSlotsFromFullUnit(ares);

    const laErPpcs = aiWeapons.filter(
      (w) => w.location === 'LEFT_ARM' && w.id.startsWith('er-ppc-'),
    );
    expect(laErPpcs).toHaveLength(2);
    const laBindings = bindCriticalSlotWeaponsForLocation(
      critSlots.LEFT_ARM ?? [],
      'LEFT_ARM',
      aiWeapons,
      { isSuperHeavy: true },
    );
    const laBoundIds = Array.from(laBindings.values())
      .filter((b) => b.weapon?.id.startsWith('er-ppc-'))
      .map((b) => b.weapon?.id);
    expect(laBoundIds).toEqual(laErPpcs.map((w) => w.id));

    const raStreakSrm6s = aiWeapons.filter(
      (w) => w.location === 'RIGHT_ARM' && w.id.startsWith('streak-srm-6-'),
    );
    expect(raStreakSrm6s).toHaveLength(3);
    const raBindings = bindCriticalSlotWeaponsForLocation(
      critSlots.RIGHT_ARM ?? [],
      'RIGHT_ARM',
      aiWeapons,
      { isSuperHeavy: true },
    );
    const raBoundIds = Array.from(raBindings.values())
      .filter((b) => b.weapon?.id.startsWith('streak-srm-6-'))
      .map((b) => b.weapon?.id);
    expect(raBoundIds).toEqual(raStreakSrm6s.map((w) => w.id));
  });

  it('deduces even synthetic multi-slot splits and refuses to invent splits when unknown slot counts are ambiguous', () => {
    const customA: IWeapon = {
      id: 'synthetic-beam-0',
      name: 'Synthetic Beam',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: 7,
      heat: 4,
      minRange: 0,
      ammoPerTon: -1,
      destroyed: false,
      location: 'RIGHT_TORSO',
    };
    const customB: IWeapon = { ...customA, id: 'synthetic-beam-1' };

    // 4 slots across 2 installs -> cleanly deduces 2 slots per install.
    const evenBindings = bindCriticalSlotWeaponsForLocation(
      ['Synthetic Beam', 'Synthetic Beam', 'Synthetic Beam', 'Synthetic Beam'],
      'RIGHT_TORSO',
      [customA, customB],
    );
    expect(
      [0, 1, 2, 3].map((i) => ({
        id: evenBindings.get(i)?.weapon?.id,
        ambiguous: evenBindings.get(i)?.ambiguous,
      })),
    ).toEqual([
      { id: 'synthetic-beam-0', ambiguous: false },
      { id: 'synthetic-beam-0', ambiguous: false },
      { id: 'synthetic-beam-1', ambiguous: false },
      { id: 'synthetic-beam-1', ambiguous: false },
    ]);

    // 3 slots across 2 unknown-size installs -> genuinely ambiguous, refuses to guess.
    const unevenBindings = bindCriticalSlotWeaponsForLocation(
      ['Synthetic Beam', 'Synthetic Beam', 'Synthetic Beam'],
      'RIGHT_TORSO',
      [customA, customB],
    );
    expect(
      [0, 1, 2].map((i) => ({
        id: unevenBindings.get(i)?.weapon?.id,
        ambiguous: unevenBindings.get(i)?.ambiguous,
        candidates: unevenBindings.get(i)?.candidateIds,
      })),
    ).toEqual([
      {
        id: undefined,
        ambiguous: true,
        candidates: ['synthetic-beam-0', 'synthetic-beam-1'],
      },
      {
        id: undefined,
        ambiguous: true,
        candidates: ['synthetic-beam-0', 'synthetic-beam-1'],
      },
      {
        id: undefined,
        ambiguous: true,
        candidates: ['synthetic-beam-0', 'synthetic-beam-1'],
      },
    ]);

    // Orphan excess slot beyond k * catalogSlots (3 slots for 2 Medium Lasers)
    // binds the 2 real installs and marks the 3rd orphan slot ambiguous.
    const ml0: IWeapon = {
      ...customA,
      id: 'medium-laser-0',
      name: 'Medium Laser',
    };
    const ml1: IWeapon = { ...ml0, id: 'medium-laser-1' };
    const excessBindings = bindCriticalSlotWeaponsForLocation(
      ['Medium Laser', 'Medium Laser', 'Medium Laser'],
      'RIGHT_TORSO',
      [ml0, ml1],
    );
    expect(excessBindings.get(0)?.weapon?.id).toBe('medium-laser-0');
    expect(excessBindings.get(1)?.weapon?.id).toBe('medium-laser-1');
    expect(excessBindings.get(2)).toEqual({
      slotIndex: 2,
      weapon: undefined,
      ambiguous: true,
      candidateIds: ['medium-laser-0', 'medium-laser-1'],
    });

    // Direct singular lookup on repeated ambiguous mounts is deterministic and refuses to guess.
    const unknownWeapons = [customA, customB];
    expect(
      weaponForCriticalSlot('Synthetic Beam', 'RIGHT_TORSO', unknownWeapons),
    ).toBeUndefined();
    expect(
      weaponForCriticalSlot('Synthetic Beam', 'RIGHT_TORSO', unknownWeapons),
    ).toBeUndefined();
  });
});
