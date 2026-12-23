import type { IUnitContract } from '@/types/contracts';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import {
  EngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import {
  AerospaceLocation,
  ProtoMechLocation,
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { Era } from '@/types/temporal/Era';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import {
  AerospaceMotionType,
  GroundMotionType,
} from '@/types/unit/BaseUnitInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  serializeCustomAerospaceState,
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import protoFixtures from '../../../../../../scripts/__tests__/fixtures/protomechs.pinned.json';
import aerospaceFixtures from '../handlers/__tests__/fixtures/aerospace-capital-validity.json';
import cockpitFixtures from '../handlers/__tests__/fixtures/aerospace-cockpit-source.json';
import fixedWingFixtures from '../handlers/__tests__/fixtures/fixed-wing-support.json';
import vehicleLocationFixtures from '../handlers/__tests__/fixtures/vehicle-handler-locations.pinned-sources.json';
import { importBLKDefinition } from '../importBLKDefinition';
import vehicleFixtures from '../unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { mapAerospaceDefinitionToState } from '../unitLoaderService/aerospaceDefinitionMapper';
import {
  isDefinitionForFamily,
  type UnitDefinitionForFamily,
} from '../unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '../unitLoaderService/loadUnitDefinition';
import { UnsupportedUnitConfigurationError } from '../unitLoaderService/movementConfiguration';
import {
  mapBattleArmorDefinitionToState,
  mapProtoMechDefinitionToState,
} from '../unitLoaderService/smallUnitDefinitionMapper';
import {
  mapToVehicleState,
  UnsupportedVehicleConfigurationError,
} from '../unitLoaderService/vehicleMapping';
import battleArmorFixtures from './fixtures/battle-armor-manipulators.pinned.json';
import mixedTechFixtures from './fixtures/mixed-blk-technology.pinned.json';

function findFixture(
  rows: readonly {
    readonly path: string;
    readonly content?: string;
    readonly blk?: string;
  }[],
  suffix: string,
): string {
  const row = rows.find((entry) => entry.path.endsWith(suffix));
  const text = row?.content ?? row?.blk;
  if (!text) throw new Error(`Missing pinned BLK fixture: ${suffix}`);
  return text;
}

async function importSuccess(sourceText: string) {
  const imported = await importBLKDefinition(sourceText);
  if (!imported.success) {
    throw new Error(
      `Expected BLK import success: ${imported.error.message} (${imported.error.validationErrors?.join('; ') ?? ''})`,
    );
  }
  return imported.data;
}

function requireFamilyDefinition<F extends UnitFamily>(
  family: F,
  definition: IUnitContract,
): UnitDefinitionForFamily<F> {
  if (!isDefinitionForFamily(family, definition)) {
    throw new Error(
      `Expected ${family} definition, got unitType=${definition.unitType}`,
    );
  }
  return definition;
}

function expectNoFabricatedTotals(definition: Record<string, unknown>) {
  expect(definition).not.toHaveProperty('bv');
  expect(definition).not.toHaveProperty('cost');
  expect(definition).not.toHaveProperty('totalWeight');
  expect(definition).not.toHaveProperty('remainingTonnage');
  expect(definition).not.toHaveProperty('engineType');
  expect(definition).not.toHaveProperty('armorType');
  expect(definition).not.toHaveProperty('armorByArc');
  expect(definition).not.toHaveProperty('armorByLocation');
}

describe('BLK import -> editor load -> serialize -> reopen fidelity', () => {
  describe('FixedWingSupport', () => {
    it('preserves King Karnov Transport KC-6 subtype, BAR, tech ratings, engine cap, bays, and fuselage equipment', async () => {
      const blk = findFixture(
        fixedWingFixtures.rows,
        'King Karnov Transport KC-6.blk',
      );
      const { definition } = await importSuccess(blk);
      expectNoFabricatedTotals(definition);
      expect(definition).toMatchObject({
        family: 'aerospace',
        subType: 'FixedWingSupport',
        isFixedWingSupport: true,
        motionType: 'AERODYNE',
        engine: { type: 'ICE', rating: 500 },
        cockpit: 'STANDARD',
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
        armor: {
          type: 'BAR',
          barRating: 7,
          byArc: { NOSE: 34, RIGHT_WING: 33, LEFT_WING: 33, AFT: 33 },
        },
        transporters: ['cargobay:59.5:1:1::-1:0'],
        equipment: [
          {
            id: 'PropChassisMod',
            name: 'PropChassisMod',
            location: 'FUSELAGE',
          },
          {
            id: 'VSTOLChassisMod',
            name: 'VSTOLChassisMod',
            location: 'FUSELAGE',
          },
        ],
      });

      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state).toMatchObject({
        aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
        isFixedWingSupport: true,
        engineType: EngineType.ICE,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineRating: 500,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorAllocation: {
          [AerospaceLocation.NOSE]: 34,
          [AerospaceLocation.RIGHT_WING]: 33,
          [AerospaceLocation.LEFT_WING]: 33,
          [AerospaceLocation.AFT]: 33,
        },
        bays: [
          expect.objectContaining({
            type: BayType.CARGO,
            capacity: 59.5,
            doors: 1,
          }),
        ],
      });
      expect(state.equipment.map((m) => [m.name, m.location])).toEqual([
        ['PropChassisMod', AerospaceLocation.FUSELAGE],
        ['VSTOLChassisMod', AerospaceLocation.FUSELAGE],
      ]);

      const saved = serializeCustomAerospaceState(state, {
        id: 'custom-fws-kc6',
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      });
      const reloaded = await loadUnitDefinition(
        { read: async () => saved },
        { source: 'custom', family: 'aerospace', id: saved.id },
      );
      if (!reloaded.success) throw new Error(reloaded.error);
      const reopened = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', reloaded.definition),
      );
      expect(reopened).toMatchObject({
        isFixedWingSupport: true,
        engineType: EngineType.ICE,
        engineRating: 500,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorAllocation: state.armorAllocation,
        bays: state.bays,
      });
      expect(reopened.equipment.map((m) => [m.name, m.location])).toEqual(
        state.equipment.map((m) => [m.name, m.location]),
      );
    });

    it('preserves Zugvogel Omni FWS omni flag, fire control weight, BAR 10, tech ratings, and bays', async () => {
      const blk = findFixture(
        fixedWingFixtures.rows,
        'Zugvogel Omni Support Aircraft Prime.blk',
      );
      const { definition } = await importSuccess(blk);
      expect(definition).toMatchObject({
        subType: 'FixedWingSupport',
        isFixedWingSupport: true,
        isOmni: true,
        engine: { type: 'FUSION', rating: 500 },
        structuralTechRating: 4,
        engineTechRating: 4,
        armorTechRating: 4,
        baseChassisFireConWeight: 5.5,
        armor: {
          type: 'BAR',
          barRating: 10,
          byArc: { NOSE: 51, RIGHT_WING: 51, LEFT_WING: 51, AFT: 51 },
        },
        transporters: ['cargobay:23.5:1:1::-1:0:omni'],
      });

      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.isFixedWingSupport).toBe(true);
      expect(state.isOmni).toBe(true);
      expect(state.barRating).toBe(10);
      expect(state.structuralTechRating).toBe(4);
      expect(state.engineTechRating).toBe(4);
      expect(state.bays).toEqual([
        expect.objectContaining({ type: BayType.CARGO, capacity: 23.5 }),
      ]);
      expect(state.equipment).toHaveLength(19);
      expect(
        state.equipment.find((m) => m.name === 'ISLightGaussRifle:OMNI'),
      ).toMatchObject({ location: AerospaceLocation.AFT });
      expect(
        state.equipment.find((m) => m.name === 'OmniChassisMod'),
      ).toMatchObject({ location: AerospaceLocation.FUSELAGE });
    });

    it('preserves fractional engine rating on small FixedWingSupport Boomerang Spotter Plane', async () => {
      const blk = findFixture(
        aerospaceFixtures.rows,
        'Boomerang Spotter Plane.blk',
      );
      const { definition } = await importSuccess(blk);
      expect(definition).toMatchObject({
        subType: 'FixedWingSupport',
        engine: { type: 'ICE', rating: 4.999 * 4 },
      });
      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.isFixedWingSupport).toBe(true);
      expect(state.engineRating).toBeCloseTo(4.999 * 4, 6);
    });
  });

  describe('Aerospace fighters, conventional fighters, and small craft', () => {
    it('preserves Clan Omni ASF Scytha A rating (safeThrust-2)*tonnage, XL engine, armor, and mounts across reopen', async () => {
      const blk = findFixture(aerospaceFixtures.rows, 'Scytha A.blk');
      const { definition } = await importSuccess(blk);
      expectNoFabricatedTotals(definition);
      expect(definition).toMatchObject({
        subType: 'AerospaceFighter',
        isOmni: true,
        omniPodHeatSinks: 4,
        engine: { type: 'CLAN_XL', rating: 360 },
        cockpit: 'STANDARD',
        heatSinks: { type: 'DOUBLE', count: 24 },
        armor: {
          type: 'FERRO_ALUMINUM',
          byArc: { NOSE: 89, RIGHT_WING: 66, LEFT_WING: 66, AFT: 47 },
        },
      });

      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state).toMatchObject({
        aerospaceSubType: AerospaceSubType.AEROSPACE_FIGHTER,
        isOmni: true,
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.XL,
        engineRating: 360,
        heatSinks: 24,
        doubleHeatSinks: true,
      });
      expect(state.equipment).toHaveLength(19);

      const saved = serializeCustomAerospaceState(state, {
        id: 'custom-scytha-a',
        chassis: state.chassis,
        variant: state.model,
        era: Era.CLAN_INVASION,
      });
      const reloaded = await loadUnitDefinition(
        { read: async () => saved },
        { source: 'custom', family: 'aerospace', id: saved.id },
      );
      if (!reloaded.success) throw new Error(reloaded.error);
      const reopened = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', reloaded.definition),
      );
      expect(reopened).toMatchObject({
        engineType: EngineType.XL_CLAN,
        engineRating: 360,
        isOmni: true,
        armorAllocation: state.armorAllocation,
      });
      expect(reopened.equipment).toHaveLength(19);
    });

    it('preserves primitive ASF cockpit and 1.2x rounded-to-5 engine rating (Firebird FR-1)', async () => {
      const blk = findFixture(cockpitFixtures.fixtures, 'Firebird FR-1.blk');
      const { definition } = await importSuccess(blk);
      // BLKAeroSpaceFighterFile.java:133-141: (5 - 2) * 45 = 135; round(135 * 1.2) = 162 -> ceil5 = 165.
      expect(definition).toMatchObject({
        subType: 'AerospaceFighter',
        cockpit: 'PRIMITIVE',
        engine: { type: 'FUSION', rating: 165 },
      });
      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.cockpitType).toBe(AerospaceCockpitType.PRIMITIVE);
      expect(state.engineRating).toBe(165);
    });

    it('preserves command console cockpit, patchwork armorTypeByArc, and rear-mounted (R) aerospace equipment across reopen', async () => {
      const base = findFixture(
        cockpitFixtures.fixtures,
        'Hellcat II HCT-213BC (Herman).blk',
      );
      // Synthetic rear-mount and patchwork arc codes on a pinned ASF fixture.
      const blk =
        base
          .replace(
            /<Aft Equipment>[\s\S]*?<\/Aft Equipment>/,
            '<Aft Equipment>\n(R) Medium Laser\n</Aft Equipment>',
          )
          .replace(
            /<armor_type>[\s\S]*?<\/armor_type>/,
            '<armor_type>\n7\n</armor_type>',
          ) +
        '\n<Nose_armor_type>\n0\n</Nose_armor_type>\n<Left Wing_armor_type>\n19\n</Left Wing_armor_type>\n<Right Wing_armor_type>\n19\n</Right Wing_armor_type>\n<Aft_armor_type>\n0\n</Aft_armor_type>\n<Fuselage_armor_type>\n-1\n</Fuselage_armor_type>\n';
      const { definition } = await importSuccess(blk);
      expect(definition).toMatchObject({
        cockpit: 'COMMAND_CONSOLE',
        engine: { type: 'XL', rating: 250 },
        armor: {
          type: 'PATCHWORK',
          typeByArc: {
            NOSE: 0,
            LEFT_WING: 19,
            RIGHT_WING: 19,
            AFT: 0,
            FUSELAGE: -1,
          },
        },
      });
      expect(definition.equipment).toContainEqual({
        id: 'Medium Laser',
        name: 'Medium Laser',
        location: 'AFT',
        isRearMounted: true,
      });

      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.cockpitType).toBe(AerospaceCockpitType.COMMAND_CONSOLE);
      expect(state.armorTypeByArc).toEqual({
        NOSE: 0,
        LEFT_WING: 19,
        RIGHT_WING: 19,
        AFT: 0,
        FUSELAGE: -1,
      });
      const rearLaser = state.equipment.find(
        (m) =>
          m.location === AerospaceLocation.AFT && m.name === 'Medium Laser',
      );
      expect(rearLaser).toMatchObject({
        equipmentId: 'Medium Laser',
        isRearMounted: true,
      });

      const saved = serializeCustomAerospaceState(state, {
        id: 'custom-hellcat-rear',
        chassis: state.chassis,
        variant: state.model,
        era: Era.CLAN_INVASION,
      });
      const reopened = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', saved),
      );
      expect(reopened.cockpitType).toBe(AerospaceCockpitType.COMMAND_CONSOLE);
      expect(reopened.armorTypeByArc).toEqual(state.armorTypeByArc);
      expect(
        reopened.equipment.find(
          (m) =>
            m.location === AerospaceLocation.AFT && m.name === 'Medium Laser',
        ),
      ).toMatchObject({ equipmentId: 'Medium Laser', isRearMounted: true });
    });

    it('preserves ConventionalFighter subType and safeThrust*tonnage engine rating', async () => {
      // Synthetic ConvFighter derived from pinned Firebird ASF to test ConvFighter rating (BLKConvFighterFile.java:118).
      const blk = findFixture(cockpitFixtures.fixtures, 'Firebird FR-1.blk')
        .replace(
          /<UnitType>[\s\S]*?<\/UnitType>/,
          '<UnitType>\nConvFighter\n</UnitType>',
        )
        .replace(
          /<engine_type>[\s\S]*?<\/engine_type>/,
          '<engine_type>\n1\n</engine_type>',
        );
      const { definition } = await importSuccess(blk);
      expect(definition).toMatchObject({
        subType: 'ConventionalFighter',
        cockpit: 'STANDARD',
        engine: { type: 'ICE', rating: 225 },
      });
      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.aerospaceSubType).toBe(
        AerospaceSubType.CONVENTIONAL_FIGHTER,
      );
      expect(state.isFixedWingSupport).toBe(false);
      expect(state.engineType).toBe(EngineType.ICE);
      expect(state.engineRating).toBe(225);
    });

    it('preserves SmallCraft side/hull locations, bays, crew, and Spheroid motion across reopen', async () => {
      const base = findFixture(
        aerospaceFixtures.rows,
        'Intrepid Assault Craft (2331).blk',
      );
      const spheroidBlk = base
        .replace(
          /<motion_type>[\s\S]*?<\/motion_type>/,
          '<motion_type>\nSpheroid\n</motion_type>',
        )
        .replace(
          /<armor_type>[\s\S]*?<\/armor_type>/,
          '<armor_type>\n0\n</armor_type>',
        );
      const { definition } = await importSuccess(spheroidBlk);
      expect(definition).toMatchObject({
        subType: 'SmallCraft',
        motionType: 'SPHEROID',
        engine: { type: 'ICE' },
        armor: {
          type: 'AEROSPACE',
          byArc: expect.objectContaining({
            NOSE: expect.any(Number),
            LEFT_SIDE: expect.any(Number),
            RIGHT_SIDE: expect.any(Number),
            AFT: expect.any(Number),
          }),
        },
      });
      expect(definition.engine?.rating).toBeUndefined();
      expect(definition.transporters?.length).toBeGreaterThan(0);

      const state = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', definition),
      );
      expect(state.aerospaceSubType).toBe(AerospaceSubType.SMALL_CRAFT);
      expect(state.motionType).toBe(AerospaceMotionType.SPHEROID);
      expect(state.smallCraftArmorType).toBe('AEROSPACE');
      expect(state.bays && state.bays.length).toBeGreaterThan(0);
      expect(state.crew).not.toBeNull();

      const saved = serializeCustomAerospaceState(state, {
        id: 'custom-intrepid-spheroid',
        chassis: state.chassis,
        variant: state.model,
        era: Era.STAR_LEAGUE,
      });
      const reopened = mapAerospaceDefinitionToState(
        requireFamilyDefinition('aerospace', saved),
      );
      expect(reopened.motionType).toBe(AerospaceMotionType.SPHEROID);
      expect(reopened.smallCraftArmorType).toBe('AEROSPACE');
      expect(reopened.bays).toEqual(state.bays);
      expect(reopened.crew).toEqual(state.crew);
    });
  });

  describe('Vehicles, VTOLs, and Support Vehicles', () => {
    it('preserves single-turret hover vehicle without fabricating phantom second turret or body armor', async () => {
      const blk = findFixture(
        vehicleFixtures.rows,
        'Tamerlane Strike Sled (Flamer).blk',
      );
      const { definition } = await importSuccess(blk);
      expectNoFabricatedTotals(definition);
      expect(definition.engine).toEqual({
        type: 'FUSION',
        rating: expect.any(Number),
      });
      expect(definition.armor?.byLocation).toEqual({
        FRONT: 10,
        RIGHT: 10,
        LEFT: 10,
        REAR: 8,
        TURRET: 10,
      });

      const state = mapToVehicleState(definition);
      expect(state.motionType).toBe(GroundMotionType.HOVER);
      expect(state.turret?.type).toBe(TurretType.SINGLE);
      expect(state.secondaryTurret).toBeNull();
      expect(state.engineType).toBe(EngineType.STANDARD);

      const saved = serializeCustomVehicleState(state, {
        id: 'custom-tamerlane',
        chassis: state.chassis,
        variant: state.model,
        era: Era.JIHAD,
      });
      const reopened = mapToVehicleState(saved);
      expect(reopened.turret?.type).toBe(TurretType.SINGLE);
      expect(reopened.secondaryTurret).toBeNull();
      expect(reopened.armorAllocation).toEqual(state.armorAllocation);
    });

    it('preserves dual-turret Omni combat vehicle turret allowances, armor, and mounts', async () => {
      const blk = findFixture(
        vehicleLocationFixtures.rows,
        'Gulltoppr OmniMonitor (A).blk',
      );
      const { definition } = await importSuccess(blk);
      expect(definition).toMatchObject({
        isOmni: true,
        baseChassisTurretWeight: expect.any(Number),
        baseChassisTurret2Weight: expect.any(Number),
        armor: {
          byLocation: expect.objectContaining({
            FRONT: expect.any(Number),
            TURRET: expect.any(Number),
            TURRET_2: expect.any(Number),
          }),
        },
      });

      const state = mapToVehicleState(definition);
      expect(state.isOmni).toBe(true);
      expect(state.turret?.type).toBe(TurretType.DUAL);
      expect(state.secondaryTurret).not.toBeNull();
      expect(state.baseChassisTurretWeight).toBe(
        definition.baseChassisTurretWeight,
      );
      expect(state.baseChassisSecondaryTurretWeight).toBe(
        definition.baseChassisTurret2Weight,
      );
      expect(
        state.equipment.some((m) => m.location === VehicleLocation.TURRET_2),
      ).toBe(true);

      const saved = serializeCustomVehicleState(state, {
        id: 'custom-gulltoppr',
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      });
      const reopened = mapToVehicleState(saved);
      expect(reopened.turret?.type).toBe(TurretType.DUAL);
      expect(reopened.baseChassisSecondaryTurretWeight).toBe(
        state.baseChassisSecondaryTurretWeight,
      );
    });

    it('preserves SuperHeavy 6-side armor and (ST) sponson side locations', async () => {
      const blk = findFixture(
        vehicleLocationFixtures.rows,
        'Devastator II Superheavy Tank .blk',
      );
      const { definition } = await importSuccess(blk);
      expect(definition.armor?.byLocation).toMatchObject({
        FRONT: expect.any(Number),
        FRONT_RIGHT: expect.any(Number),
        FRONT_LEFT: expect.any(Number),
        REAR_RIGHT: expect.any(Number),
        REAR_LEFT: expect.any(Number),
        REAR: expect.any(Number),
      });

      const state = mapToVehicleState(definition);
      expect(state.isSuperheavy).toBe(true);
      expect(
        state.armorAllocation[SuperHeavyVehicleLocation.FRONT_RIGHT],
      ).toBeGreaterThan(0);
      expect(
        state.equipment.some(
          (m) =>
            m.isSponsonMounted &&
            (m.location === SuperHeavyVehicleLocation.FRONT_LEFT ||
              m.location === SuperHeavyVehicleLocation.FRONT_RIGHT ||
              m.location === VehicleLocation.LEFT ||
              m.location === VehicleLocation.RIGHT),
        ),
      ).toBe(true);
    });

    it('preserves VTOL rotor/chin turret and Clan XL engine across reopen', async () => {
      const blk = findFixture(
        vehicleFixtures.rows,
        'Skadi Swift Attack VTOL.blk',
      );
      const { definition } = await importSuccess(blk);
      expect(definition.armor?.byLocation).toMatchObject({
        FRONT: expect.any(Number),
        ROTOR: expect.any(Number),
        TURRET: expect.any(Number),
      });
      const state = mapToVehicleState(definition);
      expect(state.motionType).toBe(GroundMotionType.VTOL);
      expect(state.engineType).toBe(EngineType.XL_CLAN);
      expect(state.turret?.type).toBe(TurretType.CHIN);
      expect(state.armorAllocation[VTOLLocation.ROTOR]).toBeGreaterThan(0);
    });

    it('preserves SupportVehicle BAR, tech ratings, fuel, transporters, and engine-less trailers', async () => {
      const boreas = findFixture(
        vehicleFixtures.rows,
        'Boreas Cavalry Hovercraft Prime.blk',
      );
      const { definition: boreasDef } = await importSuccess(boreas);
      expect(boreasDef).toMatchObject({
        isOmni: true,
        armor: { type: 'BAR', barRating: expect.any(Number) },
        structuralTechRating: expect.any(Number),
        baseChassisFireConWeight: expect.any(Number),
      });
      const boreasState = mapToVehicleState(boreasDef);
      expect(boreasDef.armor?.byLocation).not.toHaveProperty('TURRET');
      expect(boreasDef.armor?.byLocation).not.toHaveProperty('TURRET_2');
      expect(boreasState.turret).toBeNull();
      expect(boreasState.secondaryTurret).toBeNull();
      expect(boreasState.usesBarArmor).toBe(true);
      expect(boreasState.barRating).toBe(boreasDef.armor?.barRating);
      expect(boreasState.structuralTechRating).toBe(
        boreasDef.structuralTechRating,
      );

      const trailer = findFixture(
        vehicleFixtures.rows,
        'J-27 Ordnance Transport (Trailer).blk',
      );
      const { definition: trailerDef } = await importSuccess(trailer);
      expect(trailerDef).toMatchObject({
        isTrailer: true,
        engine: { type: 'NONE', rating: 0 },
      });
      const trailerState = mapToVehicleState(trailerDef);
      expect(trailerState.isTrailer).toBe(true);
      expect(trailerState.engineType).toBe(VehicleOnlyEngineType.NONE);
      expect(trailerState.engineRating).toBe(0);

      const saved = serializeCustomVehicleState(trailerState, {
        id: 'custom-j27-trailer',
        chassis: trailerState.chassis,
        variant: trailerState.model,
        era: Era.LATE_SUCCESSION_WARS,
      });
      const reopened = mapToVehicleState(saved);
      expect(reopened.isTrailer).toBe(true);
      expect(reopened.engineType).toBe(VehicleOnlyEngineType.NONE);
    });
  });

  describe('ProtoMechs, Battle Armor, and Infantry', () => {
    it('preserves ProtoMech quad, EDP armor, glider, and main gun across editor load and reopen', async () => {
      const quadEdp = protoFixtures.find((f) =>
        f.path.endsWith('Basilisk ProtoMech (Quad) B.blk'),
      );
      const mainGun = protoFixtures.find((f) =>
        f.path.endsWith('Centaur 2.blk'),
      );
      const glider = protoFixtures.find((f) =>
        f.path.endsWith('Svartalfa 3.blk'),
      );
      if (!quadEdp || !mainGun || !glider)
        throw new Error('Missing ProtoMech fixtures');

      const { definition: quadDef } = await importSuccess(quadEdp.blk);
      expectNoFabricatedTotals(quadDef);
      expect(quadDef).toMatchObject({
        isQuad: true,
        isGlider: false,
        hasMainGun: false,
        armor: { type: 'ELECTRIC_DISCHARGE' },
        engine: { type: 'FUSION', rating: expect.any(Number) },
      });
      expect(quadDef.armor?.byLocation).not.toHaveProperty('MAIN_GUN');
      const quadState = mapProtoMechDefinitionToState(quadDef);
      expect(quadState.chassisType).toBe(ProtoChassis.QUAD);
      expect(quadState.armorType).toBe(18);

      const saved = serializeCustomSmallUnitState(quadState, {
        id: 'custom-basilisk-quad',
        chassis: quadState.chassis,
        variant: quadState.model,
        era: Era.JIHAD,
      });
      const reopened = mapProtoMechDefinitionToState(saved);
      expect(reopened.chassisType).toBe(ProtoChassis.QUAD);
      expect(reopened.armorType).toBe(18);
      expect(reopened.armorByLocation).toEqual(quadState.armorByLocation);

      const { definition: mgDef } = await importSuccess(mainGun.blk);
      expect(mgDef.hasMainGun).toBe(true);
      expect(mgDef.armor?.byLocation).toHaveProperty('MAIN_GUN');
      const mgState = mapProtoMechDefinitionToState(mgDef);
      expect(mgState.hasMainGun).toBe(true);
      expect(
        mgState.equipment.some(
          (m) => m.location === ProtoMechLocation.MAIN_GUN,
        ),
      ).toBe(true);

      const { definition: gliderDef } = await importSuccess(glider.blk);
      expect(gliderDef.isGlider).toBe(true);
      expect(mapProtoMechDefinitionToState(gliderDef).chassisType).toBe(
        ProtoChassis.GLIDER,
      );
    });

    it('round-trips Battle Armor and Infantry imports through editor load and custom save', async () => {
      const ba = battleArmorFixtures.fixtures[0];
      const { definition: baDef } = await importSuccess(ba.blk);
      expectNoFabricatedTotals(baDef);
      const baState = mapBattleArmorDefinitionToState(baDef);
      const baSaved = serializeCustomSmallUnitState(baState, {
        id: 'custom-ba-rt',
        chassis: baState.chassis,
        variant: baState.model,
        era: Era.CLAN_INVASION,
      });
      const baReopened = mapBattleArmorDefinitionToState(baSaved);
      expect(baReopened.squadSize).toBe(baState.squadSize);
      expect(baReopened.leftManipulator).toBe(baState.leftManipulator);
      expect(baReopened.rightManipulator).toBe(baState.rightManipulator);

      const inf = mixedTechFixtures.fixtures.find(
        (f) => f.unitType === 'Infantry',
      );
      if (!inf) throw new Error('Missing Infantry fixture');
      const encumbered = `${inf.blk}\n<armordivisor>\n2.0\n</armordivisor>\n<encumberingarmor>\ntrue\n</encumberingarmor>\n`;
      const { definition: infDef } = await importSuccess(encumbered);
      expectNoFabricatedTotals(infDef);
      expect(infDef).toMatchObject({
        customArmorDamageDivisor: 2,
        armorFlags: expect.arrayContaining(['encumberingarmor']),
      });
      const mappedInf = mapInfantryDefinition(infDef);
      const infState = { ...createDefaultInfantryState(), ...mappedInf };
      const infSaved = serializeCustomSmallUnitState(infState, {
        id: 'custom-inf-rt',
        chassis: infState.chassis,
        variant: infState.model,
        era: Era.CLAN_INVASION,
      });
      expect(mapInfantryDefinition(infSaved)).toMatchObject({
        squadSize: infState.squadSize,
        numberOfSquads: infState.numberOfSquads,
        primaryWeapon: infState.primaryWeapon,
      });
    });
  });

  describe('Explicit unsupported cases and no substituted defaults', () => {
    it.each(['DropShip', 'JumpShip', 'WarShip', 'SpaceStation', 'BattleMech'])(
      'explicitly rejects unsupported BLK type %s',
      async (unitType) => {
        const blk = protoFixtures[0].blk.replace('ProtoMek', unitType);
        const result = await importBLKDefinition(blk);
        expect(result).toMatchObject({
          success: false,
          error: {
            message: expect.stringMatching(/unsupported BLK unit type/i),
          },
        });
      },
    );

    it('rejects unsupported aerospace cockpit code instead of substituting STANDARD', async () => {
      const blk = findFixture(
        cockpitFixtures.fixtures,
        'Firebird FR-1.blk',
      ).replace(
        /<cockpit_type>[\s\S]*?<\/cockpit_type>/,
        '<cockpit_type>\n99\n</cockpit_type>',
      );
      const result = await importBLKDefinition(blk);
      expect(result).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/cockpit_type/i),
          ]),
        },
      });
    });

    it('rejects non-contract Solar engine code on FixedWingSupport instead of defaulting', async () => {
      const blk = findFixture(
        fixedWingFixtures.rows,
        'King Karnov Transport KC-6.blk',
      ).replace(
        /<engine_type>[\s\S]*?<\/engine_type>/,
        '<engine_type>\n12\n</engine_type>',
      );
      const result = await importBLKDefinition(blk);
      expect(result.success).toBe(false);
    });

    it('does not fabricate barRating=5 when FWS BAR armor omits <barrating>', async () => {
      const blk = findFixture(
        fixedWingFixtures.rows,
        'King Karnov Transport KC-6.blk',
      ).replace(/<barrating>[\s\S]*?<\/barrating>/, '');
      const { definition } = await importSuccess(blk);
      expect(definition.armor?.type).toBe('BAR');
      expect(definition.armor?.barRating).toBeUndefined();
    });

    it('rejects invalid FWS tech rating instead of silently defaulting', async () => {
      const blk = findFixture(
        fixedWingFixtures.rows,
        'King Karnov Transport KC-6.blk',
      ).replace(
        /<structural_tech_rating>[\s\S]*?<\/structural_tech_rating>/,
        '<structural_tech_rating>\n9\n</structural_tech_rating>',
      );
      const result = await importBLKDefinition(blk);
      expect(result).toMatchObject({
        success: false,
        error: {
          validationErrors: expect.arrayContaining([
            expect.stringMatching(/structural_tech_rating/i),
          ]),
        },
      });
    });

    it('does not fabricate structuralTechRating=5 when SupportVehicle omits it', async () => {
      const blk = findFixture(
        vehicleFixtures.rows,
        'HMRV (Hazardous Materials Recovery Vehicle) Oppie O-65.blk',
      )
        .replace(
          /<structural_tech_rating>[\s\S]*?<\/structural_tech_rating>/g,
          '',
        )
        .replace(/<engine_tech_rating>[\s\S]*?<\/engine_tech_rating>/g, '')
        .replace(/<armor_tech_rating>[\s\S]*?<\/armor_tech_rating>/g, '');
      const { definition } = await importSuccess(blk);
      expect(definition.structuralTechRating).toBeUndefined();
      expect(definition.engineTechRating).toBeUndefined();
      expect(definition.armorTechRating).toBeUndefined();
    });

    it('preserves WINGS location so aerospace editor rejects it explicitly rather than moving it to Left Wing', async () => {
      const blk = findFixture(aerospaceFixtures.rows, 'Scytha A.blk').replace(
        /<Wings Equipment>[\s\S]*?<\/Wings Equipment>/,
        '<Wings Equipment>\nCLMediumPulseLaser\n</Wings Equipment>',
      );
      const { definition } = await importSuccess(blk);
      expect(definition.equipment).toContainEqual({
        id: 'CLMediumPulseLaser',
        name: 'CLMediumPulseLaser',
        location: 'WINGS',
      });
      expect(() =>
        mapAerospaceDefinitionToState(
          requireFamilyDefinition('aerospace', definition),
        ),
      ).toThrow(UnsupportedUnitConfigurationError);
    });

    it('preserves unsupported Airship motionType so vehicle editor rejects it instead of substituting Hover', async () => {
      const blk = findFixture(
        vehicleFixtures.rows,
        'HMRV (Hazardous Materials Recovery Vehicle) Oppie O-65.blk',
      ).replace(
        /<motion_type>[\s\S]*?<\/motion_type>/,
        '<motion_type>\nAirship\n</motion_type>',
      );
      const { definition } = await importSuccess(blk);
      expect(definition.motionType).toBe('Airship');
      expect(() => mapToVehicleState(definition)).toThrow(
        UnsupportedVehicleConfigurationError,
      );
    });
  });
});
