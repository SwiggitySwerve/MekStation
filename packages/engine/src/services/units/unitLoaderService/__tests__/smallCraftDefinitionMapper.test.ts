/**
 * Small craft definition to AerospaceState (UL-12b).
 *
 * Fixtures are the repo converter's output for three pinned mm-data sources
 * (50f7efef0c9f775b0258f8283525ed4f906e1985), fluff removed. MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - BLKSmallCraftFile.java:125-128: SI is the explicit structural_integrity tag
 * - SmallCraft.java:77-78: the side locations are Aero's wing locations, named
 *   "Left Side" and "Right Side"
 * - SmallCraft.java:651-680: a rear-mounted side weapon fires into the aft-side arc
 * - SmallCraft.java:75-78: location 4 is the internal "Hull"
 */

import * as fs from 'fs';
import * as path from 'path';

import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';
import { loadUnitDefinition } from '../loadUnitDefinition';
import {
  session,
  load,
  mapped,
} from './smallCraftDefinitionMapper.test-helpers';

const arcs = (state: Awaited<ReturnType<typeof mapped>>) =>
  state.equipment.map((e) => [e.equipmentId, e.location, !!e.isRearMounted]);

describe('mapAerospaceDefinitionToState for small craft', () => {
  it('maps a spheroid small craft (Dragonstar Assault Transport (3060))', async () => {
    const state = await mapped('dragonstar-assault-transport-3060');
    expect(state).toMatchObject({
      id: 'ul-12b',
      name: 'Dragonstar Assault Transport (3060)',
      mulId: '7766',
      year: 3060,
      tonnage: 150,
      unitType: UnitType.SMALL_CRAFT,
      aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
      motionType: AerospaceMotionType.SPHEROID,
      safeThrust: 5,
      maxThrust: 8,
      fuelPoints: 480,
      fuelTons: 6,
      structuralIntegrity: 6,
      heatSinks: 20,
      doubleHeatSinks: false,
      heatSinkPool: 20,
      crew: { crew: 22, passengers: 0, marines: 0, quartersTons: 110 },
      armorAllocation: {
        [AerospaceLocation.NOSE]: 86,
        [AerospaceLocation.LEFT_WING]: 73,
        [AerospaceLocation.RIGHT_WING]: 73,
        [AerospaceLocation.AFT]: 56,
      },
      isModified: false,
    });
    // Quarters lines are crew and passengers, not bays.
    expect(state.bays).toEqual([
      { type: BayType.BATTLE_ARMOR, capacity: 3, doors: 2, bayNumber: 1 },
      { type: BayType.CARGO, capacity: 4.5, doors: 0, bayNumber: 2 },
    ]);
    expect(arcs(state)).toEqual([
      ['islargepulselaser', AerospaceLocation.NOSE, false],
      ['isermediumlaser', AerospaceLocation.NOSE, false],
      ['ismediumpulselaser', AerospaceLocation.LEFT_WING, false],
      ['ismediumpulselaser', AerospaceLocation.RIGHT_WING, false],
      ['isermediumlaser', AerospaceLocation.AFT, false],
      ['isermediumlaser', AerospaceLocation.AFT, false],
    ]);
  });

  it('maps an aerodyne small craft with aft-side arcs (Aquarius Escort)', async () => {
    const state = await mapped('aquarius-escort');
    expect(state).toMatchObject({
      unitType: UnitType.SMALL_CRAFT,
      motionType: AerospaceMotionType.AERODYNE,
      structuralIntegrity: 8,
      heatSinks: 32,
      crew: { crew: 6, passengers: 0, marines: 0, quartersTons: 30 },
      bays: [],
    });
    const rear = state.equipment.filter((e) => e.isRearMounted);
    expect(rear.map((e) => [e.equipmentId, e.name, e.location])).toEqual([
      ['medium-laser', 'Medium Laser', AerospaceLocation.LEFT_WING],
      ['medium-laser', 'Medium Laser', AerospaceLocation.RIGHT_WING],
    ]);
    expect(state.equipment.filter((e) => !e.isRearMounted)).toHaveLength(12);
  });

  it('maps a Clan small craft with double heat sinks (Ares Assault Craft Mark VII-C)', async () => {
    const state = await mapped('ares-assault-craft-mark-vii-c');
    expect(state).toMatchObject({
      techBase: TechBase.CLAN,
      structuralIntegrity: 6,
      fuelPoints: 800,
      fuelTons: 10,
      heatSinks: 10,
      doubleHeatSinks: true,
      heatSinkPool: 20,
      crew: { crew: 5, passengers: 0, marines: 0, quartersTons: 25 },
      bays: [{ type: BayType.CARGO, capacity: 36.5, doors: 1, bayNumber: 1 }],
    });
  });

  it('keeps the explicit SI, not a value derived from tonnage and thrust', async () => {
    const definition = await load('aquarius-escort');
    // 200 t, thrust 4: the fighter rule would give max(20, 4) = 20.
    expect(
      mapAerospaceDefinitionToState({ ...definition, structuralIntegrity: 11 })
        .structuralIntegrity,
    ).toBe(11);
  });

  it('maps passengers, marines and a rear-mount flag the definition carries', async () => {
    const definition = await load('aquarius-escort');
    const state = mapAerospaceDefinitionToState({
      ...definition,
      passengers: 12,
      marines: 3,
      equipment: [{ id: 'srm-6', location: 'RIGHT_SIDE', isRearMounted: true }],
    });
    // 6 × 5 + 12 × 3 + 3 × 3 = 75
    expect(state.crew).toEqual({
      crew: 6,
      passengers: 12,
      marines: 3,
      quartersTons: 75,
    });
    expect(arcs(state)).toEqual([
      ['srm-6', AerospaceLocation.RIGHT_WING, true],
    ]);
  });

  it('accepts side or wing arc names on a small craft and rejects an unknown arc', async () => {
    const definition = await load('aquarius-escort');
    expect(() =>
      mapAerospaceDefinitionToState({
        ...definition,
        equipment: [
          { id: 'x', location: 'LEFT_WING', isRearMounted: false },
          { id: 'y', location: 'LEFT_SIDE', isRearMounted: false },
        ],
      }),
    ).not.toThrow();
    expect(() =>
      mapAerospaceDefinitionToState({
        ...definition,
        equipment: [{ id: 'x', location: 'WINGS', isRearMounted: false }],
      }),
    ).toThrow(
      'The aerospace editor cannot open units with equipment or armor in the wings location yet.',
    );
  });

  it('maps hull equipment on every committed small craft to the internal fuselage', async () => {
    const directory = path.join(process.cwd(), 'public/data/units/aerospace');
    const index = JSON.parse(
      fs.readFileSync(path.join(directory, 'index.json'), 'utf8'),
    ) as { units: { id: string; path: string }[] };
    const hullMounts: Record<string, string[]> = {};
    for (const row of index.units) {
      const payload = JSON.parse(
        fs.readFileSync(path.join(directory, row.path), 'utf8'),
      ) as { equipment?: { location: string }[] };
      const hull = (payload.equipment ?? []).flatMap((item, i) =>
        item.location === 'HULL' ? [`mount-${i}`] : [],
      );
      if (hull.length === 0) continue;
      const result = await loadUnitDefinition(
        { read: async () => payload },
        { source: 'canonical', id: row.id, family: 'aerospace' },
      );
      if (!result.success) throw new Error(result.error);
      if (!isDefinitionForFamily('aerospace', result.definition)) {
        throw new Error(`${row.id} is not an aerospace definition`);
      }
      const state = mapAerospaceDefinitionToState(result.definition, session);
      hullMounts[row.id] = state.equipment
        .filter((mount) => hull.includes(mount.id))
        .map((mount) => mount.location);
      expect(hullMounts[row.id]).toHaveLength(hull.length);
    }
    expect(Object.keys(hullMounts)).toHaveLength(6);
    expect(Object.keys(hullMounts)).toEqual(
      expect.arrayContaining([
        'ares-attack-craft-mark-ix',
        'nl-45-gunboat',
        'zhen-niao',
      ]),
    );
    expect(new Set(Object.values(hullMounts).flat())).toEqual(
      new Set([AerospaceLocation.FUSELAGE]),
    );
  });
});

describe('new small craft state', () => {
  it('creates a small craft with minimum crew, free SI and minimum fuel', () => {
    const state = createDefaultAerospaceState({
      name: 'New Shuttle',
      tonnage: 150,
      techBase: TechBase.INNER_SPHERE,
      isSmallCraft: true,
    });
    expect(state).toMatchObject({
      unitType: UnitType.SMALL_CRAFT,
      aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
      // defaultSI: ceil(150 / 10) = 15, which carries no SI tonnage
      structuralIntegrity: 15,
      fuelTons: 20,
      crew: { crew: 4, passengers: 0, marines: 0, quartersTons: 20 },
    });
  });
});
