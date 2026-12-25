import * as fs from 'node:fs';
import * as path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  CriticalSlotComponentType,
  CriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameSide } from '@/types/gameplay';
import {
  buildCriticalSlotManifest,
  buildDefaultCriticalSlotManifest,
} from '@/utils/gameplay/criticalHitResolution';

import { runnerConstruction } from '../SimulationRunner.nativeUnits';
import {
  hydrateCASEProtectionFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
} from '../UnitHydration';

function manifestComponentTypes(
  manifest: CriticalSlotManifest,
): readonly CriticalSlotComponentType[] {
  return Array.from(
    new Set(
      Object.values(manifest)
        .flat()
        .map((slot) => slot.componentType),
    ),
  ).sort();
}

function readPublicData<T>(...parts: readonly string[]): T {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public', 'data', ...parts),
      'utf8',
    ),
  ) as T;
}

/** Every critical-slot name on an official BattleMech that is fuel or fire. */
function battleMechFuelOrIncendiarySlotNames(): readonly string[] {
  const root = path.join('units', 'battlemechs');
  const names = new Set<string>();
  const files = fs.readdirSync(
    path.join(process.cwd(), 'public', 'data', root),
    { recursive: true, encoding: 'utf8' },
  );
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const unit = readPublicData<{
      criticalSlots?: Record<string, readonly (string | null)[]>;
    }>(root, file);
    for (const slot of Object.values(unit.criticalSlots ?? {}).flat()) {
      if (slot && /(Fuel Tank|Incendiary|Inferno)/i.test(slot)) names.add(slot);
    }
  }
  return Array.from(names).sort();
}

describe('catalog critical-slot hydration boundary', () => {
  it('hydrates Atlas catalog critical slots into the runner manifest while keeping lifecycle gaps explicit', async () => {
    const fullUnit = catalogUnitById('atlas-as7-d');
    expect(fullUnit).not.toBeNull();
    if (!fullUnit) return;

    const aiWeapons = adaptUnitFromData(fullUnit).weapons;
    expect(aiWeapons).toHaveLength(7);
    expect(aiWeapons.some((weapon) => weapon.ammoPerTon > 0)).toBe(true);

    const unitState = runnerConstruction({
      runnerUnitId: 'player-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fullUnit,
      gunnery: 4,
      piloting: 5,
    }).state;

    expect(unitState.heatSinks).toBe(20);
    expect(Object.keys(unitState.ammoState ?? {})).toHaveLength(5);
    expect(unitState.ammoState).toMatchObject({
      'left_torso-8-ammo-lrm-20': {
        weaponType: 'lrm-20',
        location: 'left_torso',
        remainingRounds: 6,
        maxRounds: 6,
        isExplosive: true,
      },
      'left_torso-9-ammo-lrm-20': {
        weaponType: 'lrm-20',
        location: 'left_torso',
        remainingRounds: 6,
        maxRounds: 6,
        isExplosive: true,
      },
      'left_torso-10-ammo-srm-6': {
        weaponType: 'srm-6',
        location: 'left_torso',
        remainingRounds: 15,
        maxRounds: 15,
        isExplosive: true,
      },
      'right_torso-10-ac-20-ammo': {
        weaponType: 'ac-20',
        location: 'right_torso',
        remainingRounds: 5,
        maxRounds: 5,
        isExplosive: true,
      },
      'right_torso-11-ac-20-ammo': {
        weaponType: 'ac-20',
        location: 'right_torso',
        remainingRounds: 5,
        maxRounds: 5,
        isExplosive: true,
      },
    });
    const manifest = hydrateCriticalSlotManifestFromFullUnit(
      fullUnit,
      aiWeapons,
    );
    expect(manifest).toBeDefined();
    expect(unitState.criticalSlotManifest).toEqual(manifest);
    if (!manifest) return;

    expect(
      Object.values(manifest)
        .flat()
        .filter((slot) => slot.componentType === 'heat_sink'),
    ).toHaveLength(8);
    expect(manifest.head).toContainEqual(
      expect.objectContaining({
        slotIndex: 3,
        componentType: 'heat_sink',
        componentName: 'Heat Sink',
      }),
    );
    expect(
      manifest.right_torso.filter((slot) => slot.componentType === 'weapon'),
    ).toHaveLength(10);
    expect(
      manifest.right_torso.filter((slot) => slot.componentType === 'ammo'),
    ).toHaveLength(2);
    expect(
      manifest.right_torso.filter((slot) => slot.componentType === 'ammo'),
    ).toEqual([
      expect.objectContaining({
        slotIndex: 10,
        ammoBinId: 'right_torso-10-ac-20-ammo',
      }),
      expect.objectContaining({
        slotIndex: 11,
        ammoBinId: 'right_torso-11-ac-20-ammo',
      }),
    ]);
    expect(
      manifest.left_torso
        .filter((slot) => slot.componentType === 'ammo')
        .map((slot) => slot.ammoBinId),
    ).toEqual([
      'left_torso-8-ammo-lrm-20',
      'left_torso-9-ammo-lrm-20',
      'left_torso-10-ammo-srm-6',
    ]);
    expect(manifestComponentTypes(buildDefaultCriticalSlotManifest())).toEqual(
      expect.not.arrayContaining(['heat_sink', 'weapon', 'ammo']),
    );
  });

  it('hydrates mounted CASE protection from catalog critical slots', async () => {
    const fullUnit = catalogUnitById('emperor-emp-6a-nerran');
    expect(fullUnit).not.toBeNull();
    if (!fullUnit) return;

    expect(hydrateCASEProtectionFromFullUnit(fullUnit)).toEqual({
      left_torso: 'case',
      right_torso: 'case',
    });

    const unitState = runnerConstruction({
      runnerUnitId: 'player-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fullUnit,
      gunnery: 4,
      piloting: 5,
    }).state;

    expect(unitState.caseProtection).toEqual({
      left_torso: 'case',
      right_torso: 'case',
    });
  });

  it('hydrates source-backed plasma cannon ammo from legacy Clan critical-slot aliases', async () => {
    const fullUnit = catalogUnitById('dasher-j');
    expect(fullUnit).not.toBeNull();
    if (!fullUnit) return;

    const aiWeapons = adaptUnitFromData(fullUnit).weapons;
    const plasmaCannon = aiWeapons.find(
      (weapon) => weapon.ammoWeaponType === 'clan-plasma-cannon',
    );
    expect(plasmaCannon).toMatchObject({
      name: 'Plasma Cannon (Clan)',
      ammoPerTon: 10,
      location: 'RIGHT_ARM',
    });

    const unitState = runnerConstruction({
      runnerUnitId: 'player-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fullUnit,
      gunnery: 4,
      piloting: 5,
    }).state;

    expect(unitState.ammoState).toMatchObject({
      'right_arm-5-clan-plasma-cannon-ammo': {
        weaponType: 'clan-plasma-cannon',
        location: 'right_arm',
        remainingRounds: 10,
        maxRounds: 10,
        isExplosive: false,
      },
    });

    const manifest = hydrateCriticalSlotManifestFromFullUnit(
      fullUnit,
      aiWeapons,
    );
    expect(manifest?.right_arm).toContainEqual(
      expect.objectContaining({
        slotIndex: 5,
        componentType: 'ammo',
        ammoBinId: 'right_arm-5-clan-plasma-cannon-ammo',
      }),
    );
  });

  it('hydrates CASE-P and prototype CASE as standard CASE without broad substring matches', () => {
    const fullUnit = {
      criticalSlots: {
        LEFT_TORSO: ['CASE-P'],
        RIGHT_TORSO: ['Prototype CASE'],
        CENTER_TORSO: ['Showcase Mount'],
      },
    } as unknown as IFullUnit;

    expect(hydrateCASEProtectionFromFullUnit(fullUnit)).toEqual({
      left_torso: 'case',
      right_torso: 'case',
    });
  });

  it('gives a Clan chassis CASE wherever it holds something, not only the side torsos', () => {
    // MegaMek 48fcb2f64 Mek.addClanCase, Mek.java:3391-3422.
    const fullUnit = {
      id: 'clan-case-probe',
      techBase: 'CLAN',
      criticalSlots: { CENTER_TORSO: ['Ammo'], LEFT_ARM: ['Ammo'] },
    } as unknown as IFullUnit;

    expect(hydrateCASEProtectionFromFullUnit(fullUnit)).toEqual({
      center_torso: 'case',
      left_arm: 'case',
    });
  });

  it('keeps CASE II stronger than CASE-P when both are mounted in the same location', () => {
    const fullUnit = {
      criticalSlots: {
        RIGHT_TORSO: ['CASE-P', 'CASE II'],
      },
    } as unknown as IFullUnit;

    expect(hydrateCASEProtectionFromFullUnit(fullUnit)).toEqual({
      right_torso: 'case_ii',
    });
  });

  it('fills the default manifest with system slots only', () => {
    expect(manifestComponentTypes(buildDefaultCriticalSlotManifest())).toEqual([
      'actuator',
      'cockpit',
      'engine',
      'gyro',
      'life_support',
      'sensor',
    ]);
  });

  it('keeps every slot type a manifest is given', () => {
    const slotTypes: readonly CriticalSlotComponentType[] = [
      'actuator',
      'ammo',
      'cockpit',
      'engine',
      'equipment',
      'gyro',
      'heat_sink',
      'jump_jet',
      'life_support',
      'sensor',
      'weapon',
    ];
    const manifest = buildCriticalSlotManifest({
      center_torso: slotTypes.map((componentType, slotIndex) => ({
        slotIndex,
        componentType,
        componentName: componentType,
        destroyed: false,
      })),
    });

    expect(manifestComponentTypes(manifest)).toEqual(
      expect.arrayContaining([...slotTypes]),
    );
  });

  it('finds only the known fuel tanks and no incendiary slots on official BattleMechs', () => {
    const otherEquipment = readPublicData<{
      items: readonly { id: string; name: string; rulesLevel: string }[];
    }>('equipment', 'official', 'miscellaneous', 'other.json');
    const nameMappings = readPublicData<Record<string, string>>(
      'equipment',
      'name-mappings.json',
    );

    expect(
      otherEquipment.items.find((item) => item.id === 'bafueltank'),
    ).toMatchObject({ name: 'Fuel Tank', rulesLevel: 'UNOFFICIAL' });
    expect(nameMappings['Extended Fuel Tank']).toBe('extended-fuel-tank');
    expect(nameMappings['Fuel Tank']).toBe('bafueltank');
    // Ruling item 3; pinned Carbine CON-8H HaulerMech.mtf:126 and
    // Vampyr SC-V-1 SalvageMech.mtf:96-98 use unsuffixed Extended Fuel Tank.
    expect(battleMechFuelOrIncendiarySlotNames()).toEqual([
      'Extended Fuel Tank',
      'LAM Fuel Tank',
    ]);
  });
});
