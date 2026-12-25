/**
 * Genuine-catalog hydration proof for CompendiumAdapter and InteractiveSession.setup
 * covering ordinary QuadMek (Goliath GOL-1H), QuadVee (Arion in Mek, Vehicle, and
 * converting states), regular Biped (Marauder MAD-3R / Atlas AS7-D), Tripod
 * (Ares ARS-V1 Zeus), and non-Meks (AC/2 Carrier, Buraq Quad BA, Basilisk Quad ProtoMech).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/units/QuadMek.java:53,631`
 * - `megamek/src/megamek/common/units/QuadVee.java:58-63,435-440,492-530,575-577`
 * - `megamek/src/megamek/common/units/TripodMek.java:111-113`
 * - `megamek/src/megamek/common/moves/MovePath.java:271-292`
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58`
 * - `megamek/src/megamek/common/units/ProtoMek.java:43`, `BattleArmor.java:90`
 */
import { describe, expect, it } from '@jest/globals';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameUnit,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { toMovementCapability } from '@/utils/gameplay/adaptedUnitProjection';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  resolveMovementCapabilityWithUnitLegProfile,
  resolveSingleForwardLateralShiftSurcharge,
} from '@/utils/gameplay/movement/lateralShift';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import { createMinimalGrid } from '../../GameEngine.helpers';
import { InteractiveSession } from '../../InteractiveSession';
import { gameUnitsWithAdaptedCombatSeeds } from '../../InteractiveSession.setup';
import { adaptUnitFromData } from '../CompendiumAdapter';
import { calculateMovement } from '../CompendiumAdapter.movement';
import {
  isQuadVeeUnitData,
  isTripodUnitData,
  mekChassisIdentityFromUnitData,
} from '../CompendiumAdapter.unitIdentity';

function requiredMovementCapability(session: InteractiveSession) {
  const capability = session.getMovementCapability('p0');
  if (!capability)
    throw new Error('The adapted unit p0 has no movement capability');
  return capability;
}

const UNITS_ROOT = path.resolve(process.cwd(), 'public/data/units');

function loadCatalogJson(relativePath: string): IFullUnit {
  return JSON.parse(
    readFileSync(path.join(UNITS_ROOT, relativePath), 'utf8'),
  ) as IFullUnit;
}

const GOLIATH_PATH = 'battlemechs/2-star-league/standard/Goliath GOL-1H.json';
const ARION_PATH = 'battlemechs/6-dark-age/experimental/Arion Unknown.json';
const MARAUDER_PATH =
  'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';
const ATLAS_PATH = 'battlemechs/2-star-league/standard/Atlas AS7-D.json';
const ARES_PATH = 'battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';
const AC2_CARRIER_PATH = 'vehicles/AC-2 Carrier.json';
const BURAQ_QUAD_BA_PATH = 'battlearmor/Buraq Fast Battle Armor (Sqd4).json';
const BASILISK_QUAD_PROTO_PATH = 'protomechs/Basilisk ProtoMech (Quad) B.json';

function createInteractiveSessionForUnit(
  playerUnitData: IFullUnit,
  options: {
    readonly abilities?: readonly string[];
    readonly destroyedLocations?: readonly string[];
    readonly playerUnitOverrides?: Partial<IGameUnit>;
  } = {},
): InteractiveSession {
  const player = {
    ...adaptUnitFromData(playerUnitData, {
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      facing: Facing.North,
    }),
    id: 'p0',
  };
  const opponent = {
    ...adaptUnitFromData(loadCatalogJson(MARAUDER_PATH), {
      side: GameSide.Opponent,
      position: { q: 0, r: 5 },
      facing: Facing.South,
    }),
    id: 'o1',
  };
  const units: IGameUnit[] = [
    {
      id: 'p0',
      name: playerUnitData.chassis,
      side: GameSide.Player,
      unitRef: playerUnitData.id,
      pilotRef: 'pilot-p0',
      gunnery: 4,
      piloting: 5,
      ...(options.abilities ? { abilities: [...options.abilities] } : {}),
      ...options.playerUnitOverrides,
    },
    {
      id: 'o1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-o1',
      gunnery: 4,
      piloting: 5,
    },
  ];
  const dice = new SeededD6Roller(19);
  const session = new InteractiveSession(
    7,
    30,
    new SeededRandom(19),
    createMinimalGrid(7),
    [player],
    [opponent],
    units,
    {},
    () => dice.rollD6(),
    [],
    ['elimination'],
    19,
  );
  for (
    let i = 0;
    i < 6 && session.getState().phase !== GamePhase.Movement;
    i++
  ) {
    session.advancePhase();
  }
  expect(session.getState().phase).toBe(GamePhase.Movement);
  return session;
}

function commitForwardRightLateralWalk(session: InteractiveSession): {
  readonly accepted: boolean;
  readonly mpUsed?: number;
  readonly details?: string;
} {
  const unit = session.getState().units.p0;
  const rightForwardDir = ((unit.facing + 1) % 6) as Facing;
  const to = hexNeighbor(unit.position, rightForwardDir);
  const before = session.getSession().events.length;
  session.applyMovement('p0', to, unit.facing, MovementType.Walk, [
    unit.position,
    to,
  ]);
  const added = session.getSession().events.slice(before);
  const declared = added.find((e) => e.type === GameEventType.MovementDeclared);
  if (declared) {
    const payload = declared.payload as IMovementDeclaredPayload;
    return {
      accepted: true,
      mpUsed: payload.mpUsed,
    };
  }
  const invalid = added.find((e) => e.type === GameEventType.MovementInvalid);
  return {
    accepted: false,
    details:
      (invalid?.payload as IMovementInvalidPayload | undefined)?.details ??
      'no event',
  };
}

describe('CompendiumAdapter & InteractiveSession.setup Quad/QuadVee hydration', () => {
  it('resolves definitive BattleMech chassis identity through one typed owner without misclassifying non-Meks', () => {
    const goliath = loadCatalogJson(GOLIATH_PATH) as unknown as Record<
      string,
      unknown
    >;
    const arion = loadCatalogJson(ARION_PATH) as unknown as Record<
      string,
      unknown
    >;
    const atlas = loadCatalogJson(ATLAS_PATH) as unknown as Record<
      string,
      unknown
    >;
    const ares = loadCatalogJson(ARES_PATH) as unknown as Record<
      string,
      unknown
    >;
    const carrier = loadCatalogJson(AC2_CARRIER_PATH) as unknown as Record<
      string,
      unknown
    >;
    const buraq = loadCatalogJson(BURAQ_QUAD_BA_PATH) as unknown as Record<
      string,
      unknown
    >;
    const basiliskQuad = loadCatalogJson(
      BASILISK_QUAD_PROTO_PATH,
    ) as unknown as Record<string, unknown>;

    expect(mekChassisIdentityFromUnitData(goliath)).toBe('quad');
    expect(isQuadVeeUnitData(goliath)).toBe(false);
    expect(isTripodUnitData(goliath)).toBe(false);

    expect(mekChassisIdentityFromUnitData(arion)).toBe('quadvee');
    expect(isQuadVeeUnitData(arion)).toBe(true);
    expect(isTripodUnitData(arion)).toBe(false);

    expect(mekChassisIdentityFromUnitData(atlas)).toBe('biped');

    expect(mekChassisIdentityFromUnitData(ares)).toBe('tripod');
    expect(isTripodUnitData(ares)).toBe(true);

    for (const nonMek of [carrier, buraq, basiliskQuad]) {
      expect(mekChassisIdentityFromUnitData(nonMek)).toBeUndefined();
      expect(isQuadVeeUnitData(nonMek)).toBe(false);
      expect(isTripodUnitData(nonMek)).toBe(false);
    }

    // Minimal synthetic record without unitType or chassis tokens stays undefined.
    expect(mekChassisIdentityFromUnitData({ id: 'synthetic' })).toBeUndefined();
  });

  it('hydrates Goliath GOL-1H (genuine QuadMek) with isQuad, quad stand-up profile, lateral shift legality, and intact auto-stand', () => {
    const goliath = loadCatalogJson(GOLIATH_PATH);
    const adapted = adaptUnitFromData(goliath);
    const capability = toMovementCapability(adapted);

    expect(adapted.isQuad).toBe(true);
    expect('isTripod' in adapted).toBe(false);
    expect('conversionMode' in adapted).toBe(false);
    expect(capability.standUpCapability).toEqual({
      standUpLegProfile: 'quad',
    });
    expect(capability.unitHeight).toBe(1);
    expect(capability.unitHeightProfile).toBeUndefined();

    const [seeded] = gameUnitsWithAdaptedCombatSeeds(
      [
        {
          id: adapted.id,
          name: 'Goliath',
          side: GameSide.Player,
          unitRef: goliath.id,
          pilotRef: 'pilot-1',
          gunnery: 4,
          piloting: 5,
        },
      ],
      [adapted],
      [],
    );
    expect(seeded.isQuad).toBe(true);
    expect('isTripod' in seeded).toBe(false);

    // Producer-supplied explicit isQuad: false is preserved over adapted default.
    const [explicitFalse] = gameUnitsWithAdaptedCombatSeeds(
      [
        {
          id: adapted.id,
          name: 'Goliath Override',
          side: GameSide.Player,
          unitRef: goliath.id,
          pilotRef: 'pilot-1',
          gunnery: 4,
          piloting: 5,
          isQuad: false,
        },
      ],
      [adapted],
      [],
    );
    expect(explicitFalse.isQuad).toBe(false);

    // End-to-end InteractiveSession: ordinary (+1 -> 2 MP) and MA (+0 -> 1 MP).
    const ordinarySession = createInteractiveSessionForUnit(goliath);
    const ordinaryUnit = ordinarySession.getState().units.p0;
    const ordinaryCap = requiredMovementCapability(ordinarySession);
    expect(ordinaryUnit.isQuad).toBe(true);
    expect(
      resolveMovementCapabilityWithUnitLegProfile(ordinaryUnit, ordinaryCap)
        ?.mekLegProfile,
    ).toBe('quad');

    const ordinaryMove = commitForwardRightLateralWalk(ordinarySession);
    expect(ordinaryMove.accepted).toBe(true);
    expect(ordinaryMove.mpUsed).toBe(2);

    const maSession = createInteractiveSessionForUnit(goliath, {
      abilities: ['maneuvering_ace'],
    });
    const maMove = commitForwardRightLateralWalk(maSession);
    expect(maMove.accepted).toBe(true);
    expect(maMove.mpUsed).toBe(1);

    // Standing up: intact Quad auto-succeeds; destroyed front leg requires PSR.
    const intactStand = projectStandUpPsr({
      grid: undefined,
      unitState: { ...ordinaryUnit, prone: true },
      unitPiloting: 5,
      movementCapability: ordinaryCap,
    });
    expect(intactStand.required).toBe(false);

    const damagedStand = projectStandUpPsr({
      grid: undefined,
      unitState: {
        ...ordinaryUnit,
        prone: true,
        destroyedLocations: ['left_arm'],
      },
      unitPiloting: 5,
      movementCapability: ordinaryCap,
    });
    expect(damagedStand.required).toBe(true);
  });

  it('hydrates Arion (QuadVee) with four legs, preserving Mek-mode lateral shift and blocking Vehicle/converting modes', () => {
    const arion = loadCatalogJson(ARION_PATH);
    const adapted = adaptUnitFromData(arion);
    const capability = toMovementCapability(adapted);

    expect(adapted.isQuad).toBe(true);
    expect('isTripod' in adapted).toBe(false);
    expect(adapted.conversionMode).toBe('mek');
    expect(capability.unitHeight).toBe(1);
    expect(capability.unitHeightProfile).toEqual({
      kind: 'quadvee',
      standingHeight: 1,
    });
    expect(capability.standUpCapability?.standUpLegProfile).toBe('quad');

    // Explicit vehicle-mode conversionMode on unitData preserves vehicle height and conversionMode.
    const adaptedTracked = adaptUnitFromData({
      ...arion,
      conversionMode: 'tracked',
    } as unknown as IFullUnit);
    expect(adaptedTracked.isQuad).toBe(true);
    expect(adaptedTracked.conversionMode).toBe('tracked');
    expect(adaptedTracked.unitHeight).toBe(0);

    // Mek mode InteractiveSession: ordinary (+1 -> 2 MP) and MA (+0 -> 1 MP); it stands without a roll (QuadMek.java:318-320).
    const mekSession = createInteractiveSessionForUnit(arion);
    const mekUnit = mekSession.getState().units.p0;
    const mekCap = requiredMovementCapability(mekSession);
    expect(mekUnit.isQuad).toBe(true);
    expect(mekCap?.unitHeightProfile).toEqual({
      kind: 'quadvee',
      standingHeight: 1,
    });

    const mekOrdinaryMove = commitForwardRightLateralWalk(mekSession);
    expect(mekOrdinaryMove.accepted).toBe(true);
    expect(mekOrdinaryMove.mpUsed).toBe(2);

    const mekMaSession = createInteractiveSessionForUnit(arion, {
      abilities: ['maneuvering_ace'],
    });
    const mekMaMove = commitForwardRightLateralWalk(mekMaSession);
    expect(mekMaMove.accepted).toBe(true);
    expect(mekMaMove.mpUsed).toBe(1);

    const mekStand = projectStandUpPsr({
      grid: undefined,
      unitState: { ...mekUnit, prone: true },
      unitPiloting: 5,
      movementCapability: mekCap,
    });
    expect(mekStand.required).toBe(false);

    // Vehicle mode via RuntimeMovementStateChanged: tracked capability, no mekLegProfile, lateral blocked even with MA.
    const vehicleSession = createInteractiveSessionForUnit(arion, {
      abilities: ['maneuvering_ace'],
    });
    vehicleSession.applyRuntimeMovementState('p0', {
      conversionMode: 'tracked',
      source: 'scenario_setup',
    });
    const vehicleUnit = vehicleSession.getState().units.p0;
    const rawVehicleCap = requiredMovementCapability(vehicleSession);
    const resolvedVehicleCap = resolveRuntimeMovementCapability(
      vehicleUnit,
      rawVehicleCap,
    );
    expect(resolvedVehicleCap?.movementMode).toBe('tracked');
    expect(resolvedVehicleCap?.unitHeight).toBe(0);
    expect(resolvedVehicleCap?.jumpMP).toBe(0);
    expect(
      resolveMovementCapabilityWithUnitLegProfile(vehicleUnit, {
        ...rawVehicleCap,
        mekLegProfile: 'quad',
      })?.mekLegProfile,
    ).toBeUndefined();

    const vehicleMove = commitForwardRightLateralWalk(vehicleSession);
    expect(vehicleMove.accepted).toBe(true);
    expect(vehicleMove.mpUsed).toBe(3);

    // Converting back to Mek mode restores Mek-mode lateral shift and height 1.
    const roundTripSession = createInteractiveSessionForUnit(arion, {
      abilities: ['maneuvering_ace'],
    });
    roundTripSession.applyRuntimeMovementState('p0', {
      conversionMode: 'tracked',
      source: 'scenario_setup',
    });
    roundTripSession.applyRuntimeMovementState('p0', {
      conversionMode: 'mek',
      source: 'scenario_setup',
    });
    const backInMekUnit = roundTripSession.getState().units.p0;
    const backInMekCap = resolveRuntimeMovementCapability(
      backInMekUnit,
      requiredMovementCapability(roundTripSession),
    );
    expect(backInMekCap?.unitHeight).toBe(1);
    expect(backInMekCap?.movementMode).toBeUndefined();
    const backInMekMove = commitForwardRightLateralWalk(roundTripSession);
    expect(backInMekMove.accepted).toBe(true);
    expect(backInMekMove.mpUsed).toBe(1);

    // Actively converting Arion: lateral shift blocked even with MA (2 reserve + 3 turn-move-turn = 5 MP).
    const convertingSession = createInteractiveSessionForUnit(arion, {
      abilities: ['maneuvering_ace'],
    });
    convertingSession.applyRuntimeMovementState('p0', {
      conversionMode: 'mek',
      source: 'conversion_action',
      conversionStepCount: 1,
      conversionMpCost: 2,
    });
    const convertingUnit = convertingSession.getState().units.p0;
    const convertingCap = resolveMovementCapabilityWithUnitLegProfile(
      convertingUnit,
      {
        ...requiredMovementCapability(convertingSession),
        mekLegProfile: 'quad',
      },
    );
    expect(convertingCap?.mekLegProfile).toBeUndefined();
    const convertingMove = commitForwardRightLateralWalk(convertingSession);
    expect(convertingMove.accepted).toBe(true);
    expect(convertingMove.mpUsed).toBe(5);
  });

  // LandAirMek.java:601-615 and QuadVee.java:378-391 ignore a mode the unit lacks.
  it.each([
    [{ conversionMode: 'fighter', mode: 'vehicle' }, 'vehicle', 0],
    [{ conversionMode: 'fighter' }, 'mek', 1],
    // QuadVee.java:368-374: a tracked movement mode is the vehicle mode.
    [{ motionType: 'Tracked' }, 'tracked', 0],
  ])('reads a QuadVee with %j as %s', (fields, conversionMode, unitHeight) => {
    const adapted = adaptUnitFromData(
      { ...loadCatalogJson(ARION_PATH), ...fields },
      { side: GameSide.Player },
    );
    expect(adapted).toMatchObject({ conversionMode, unitHeight });
  });

  it('skips a vehicle mode on a LAM', () => {
    const adapted = adaptUnitFromData(
      {
        ...loadCatalogJson(MARAUDER_PATH),
        configuration: 'LAM',
        conversionMode: 'vehicle',
        mode: 'AirMek',
      },
      { side: GameSide.Player },
    );
    expect(adapted.unitHeight).toBe(0);
  });

  it('preserves omission on regular Bipeds, preserves Tripod identity/legality, and never tags non-Meks (including Quad BA and Quad ProtoMech) as QuadMeks', () => {
    // Regular Bipeds: Atlas AS7-D & Marauder MAD-3R
    for (const rel of [ATLAS_PATH, MARAUDER_PATH]) {
      const unit = loadCatalogJson(rel);
      const adapted = adaptUnitFromData(unit);
      expect('isQuad' in adapted).toBe(false);
      expect('isTripod' in adapted).toBe(false);
      expect('conversionMode' in adapted).toBe(false);
      expect(adapted.standUpCapability).toBeUndefined();
      expect(adapted.unitHeightProfile).toBeUndefined();
    }

    const bipedSession = createInteractiveSessionForUnit(
      loadCatalogJson(MARAUDER_PATH),
    );
    expect(bipedSession.getState().units.p0.isQuad).toBeUndefined();
    const bipedOrdinaryMove = commitForwardRightLateralWalk(bipedSession);
    expect(bipedOrdinaryMove.accepted).toBe(true);
    expect(bipedOrdinaryMove.mpUsed).toBe(3);

    const bipedMaSession = createInteractiveSessionForUnit(
      loadCatalogJson(MARAUDER_PATH),
      { abilities: ['maneuvering_ace'] },
    );
    const bipedMaMove = commitForwardRightLateralWalk(bipedMaSession);
    expect(bipedMaMove.accepted).toBe(true);
    expect(bipedMaMove.mpUsed).toBe(2);

    // Tripod: Ares ARS-V1 Zeus (Walk 2)
    const ares = loadCatalogJson(ARES_PATH);
    const adaptedAres = adaptUnitFromData(ares);
    expect(adaptedAres.isTripod).toBe(true);
    expect('isQuad' in adaptedAres).toBe(false);
    expect(adaptedAres.standUpCapability).toEqual({
      standUpLegProfile: 'tripod',
    });
    expect(adaptedAres.unitHeight).toBe(2);

    const intactTripodSession = createInteractiveSessionForUnit(ares, {
      abilities: ['maneuvering_ace'],
    });
    const intactTripodMove = commitForwardRightLateralWalk(intactTripodSession);
    expect(intactTripodMove.accepted).toBe(true);
    expect(intactTripodMove.mpUsed).toBe(2);

    const damagedTripodSession = createInteractiveSessionForUnit(ares, {
      abilities: ['maneuvering_ace'],
    });
    const intactTripodUnit = damagedTripodSession.getState().units.p0;
    const damagedTripodTo = hexNeighbor(
      intactTripodUnit.position,
      ((intactTripodUnit.facing + 1) % 6) as Facing,
    );
    const damagedTripodCommit = validateCommittedMovement({
      grid: createMinimalGrid(7),
      unit: {
        ...intactTripodUnit,
        destroyedLocations: ['left_leg'],
      },
      to: damagedTripodTo,
      facing: intactTripodUnit.facing,
      movementType: MovementType.Walk,
      capability: requiredMovementCapability(damagedTripodSession),
    });
    // A lost leg leaves 1 MP.
    expect(damagedTripodCommit).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
    });

    // Non-Mek 1: Tracked Vehicle (AC/2 Carrier)
    const carrier = loadCatalogJson(AC2_CARRIER_PATH);
    const adaptedCarrier = adaptUnitFromData(carrier);
    expect('isQuad' in adaptedCarrier).toBe(false);
    expect('isTripod' in adaptedCarrier).toBe(false);
    expect(adaptedCarrier.movementMode).toBe('tracked');
    expect(adaptedCarrier.standUpCapability).toBeUndefined();
    const vehicleSession = createInteractiveSessionForUnit(carrier, {
      abilities: ['maneuvering_ace'],
    });
    const vehicleMove = commitForwardRightLateralWalk(vehicleSession);
    expect(vehicleMove.accepted).toBe(true);
    expect(vehicleMove.mpUsed).toBe(3);

    // Non-Mek 2 & 3: Quad BattleArmor (chassisType: "QUAD") and Quad ProtoMech (isQuad: true)
    // Must NEVER receive QuadMek stand-up profile or unitHeightProfile.
    const buraq = loadCatalogJson(BURAQ_QUAD_BA_PATH);
    const buraqMovement = calculateMovement(
      buraq as unknown as Record<string, unknown>,
    );
    expect(buraqMovement.standUpCapability).toBeUndefined();
    expect(buraqMovement.unitHeightProfile).toBeUndefined();
    expect(buraqMovement.turnsAreFree).toBe(true);

    const basiliskQuad = loadCatalogJson(BASILISK_QUAD_PROTO_PATH);
    const basiliskMovement = calculateMovement(
      basiliskQuad as unknown as Record<string, unknown>,
    );
    expect(basiliskMovement.standUpCapability).toBeUndefined();
    expect(basiliskMovement.unitHeightProfile).toBeUndefined();

    // Non-Mek lateral shift surcharge guard stays null even with MA.
    expect(
      resolveSingleForwardLateralShiftSurcharge({
        from: { q: 0, r: 0 },
        to: hexNeighbor({ q: 0, r: 0 }, ((Facing.North + 1) % 6) as Facing),
        fromFacing: Facing.North,
        toFacing: Facing.North,
        movementType: MovementType.Walk,
        movementCapability: toMovementCapability(adaptedCarrier),
        movementContext: {
          declaredMovementType: MovementType.Walk,
          pilotAbilities: ['maneuvering_ace'],
          lateralShiftUnit: { unitType: 'Vehicle', combatStateKind: 'vehicle' },
        },
      }),
    ).toBeNull();
  });
});
