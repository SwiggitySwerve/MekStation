/**
 * Damage to a vehicle's crew and motive system and to an aircraft's systems:
 * out of one battle, through the repair list, into the next.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IGameEvent, IGameSession, IGameUnit } from '@/types/gameplay';
import type { AerospaceEvent } from '@/utils/gameplay/aerospace/events';

import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import {
  appendEvent,
  createGameSession,
} from '@/utils/gameplay/gameSessionCore';
import {
  baseGameUnit,
  SAMPLE_AERO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import { unitMaxStateFromAdapted } from '../../maxState/unitMaxStateResolver';
import { applyUnitDelta } from '../../processors/postBattleProcessor.helpers';
import { buildTicketsFromUnitState } from '../../repair/repairQueueBuilder';
import { applyCompletedRepair } from '../../repair/repairTicketLifecycle';
import { battleCondition } from '../battleCondition';

const NOW = '3025-01-05T00:00:00.000Z';

const tank = baseGameUnit({
  unitType: UnitType.VEHICLE,
  vehicleInit: SAMPLE_VEHICLE_INIT,
  armorByLocation: { ...SAMPLE_VEHICLE_INIT.armor },
  structureByLocation: { ...SAMPLE_VEHICLE_INIT.structure },
});
const fighter = baseGameUnit({
  unitType: UnitType.AEROSPACE,
  aerospaceInit: SAMPLE_AERO_INIT,
  armorByLocation: { ...SAMPLE_AERO_INIT.armorByArc },
  structureByLocation: { si: SAMPLE_AERO_INIT.maxSI },
});

const designOf = (unit: IGameUnit) =>
  ({
    id: unit.id,
    armor: unit.armorByLocation,
    structure: unit.structureByLocation,
    aerospaceInit: unit.aerospaceInit,
  }) as unknown as IAdaptedUnit;

function open(unit: IGameUnit): IGameSession {
  return createGameSession(
    {
      mapRadius: 8,
      turnLimit: 20,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      seed: 5,
    },
    [unit],
  );
}

function play(
  session: IGameSession,
  events: readonly Pick<IGameEvent, 'type' | 'payload'>[],
): IGameSession {
  return events.reduce(
    (next, event) =>
      appendEvent(next, {
        ...event,
        id: `event-${next.events.length}`,
        gameId: next.id,
        sequence: next.events.length,
        timestamp: NOW,
        turn: 1,
        phase: GamePhase.WeaponAttack,
      }),
    session,
  );
}

/** The campaign record once the battle is settled. */
function settle(
  session: IGameSession,
  record?: IUnitCombatState,
  matchId = 'match-1',
): IUnitCombatState {
  const [delta] = deriveUnitCombatDeltas(session);
  return applyUnitDelta(record, delta, matchId, NOW);
}

const next = (unit: IGameUnit, state: IUnitCombatState): IGameUnit => ({
  ...unit,
  campaignCondition: battleCondition(designOf(unit), {
    name: unit.name,
    state,
    pilotWounds: 0,
  }),
});

const tickets = (unit: IGameUnit, state: IUnitCombatState) =>
  buildTicketsFromUnitState({
    state,
    maxState: unitMaxStateFromAdapted(unit.id, designOf(unit)),
    matchId: 'match-1',
    createdAt: NOW,
  });

const struck = (location: VehicleLocation) => ({
  type: GameEventType.DamageApplied,
  payload: {
    unitId: tank.id,
    location,
    damage: 5,
    armorRemaining: 11,
    structureRemaining: 8,
    locationDestroyed: false,
  },
});
const motive = (severity: string, mpPenalty: number) => ({
  type: GameEventType.MotiveDamaged,
  payload: { unitId: tank.id, severity, mpPenalty, rolls: [4, 4] },
});
const crew = (effect: string, componentName: string) => ({
  type: GameEventType.CriticalHitResolved,
  payload: {
    unitId: tank.id,
    location: VehicleLocation.FRONT,
    slotIndex: 0,
    componentType: componentName.toLowerCase(),
    componentName,
    effect,
    destroyed: false,
  },
});

const jam = (location: VehicleLocation, clearable = true) => ({
  type: GameEventType.CriticalHitResolved,
  payload: {
    unitId: tank.id,
    location,
    slotIndex: 0,
    componentType: 'turret',
    componentName: 'Turret jammed',
    effect: 'turret_jammed',
    destroyed: false,
    ...(clearable && { clearableTurretJam: true }),
  },
});

const vehicleState = (session: IGameSession) => {
  const { combatState } = session.currentState.units[tank.id];
  if (combatState?.kind !== 'vehicle') throw new Error('not a vehicle');
  return combatState.state;
};
const aircraftState = (session: IGameSession) => {
  const { combatState } = session.currentState.units[fighter.id];
  if (combatState?.kind !== 'aero') throw new Error('not an aircraft');
  return combatState.state;
};

describe('a vehicle', () => {
  const battle = play(open(tank), [
    struck(VehicleLocation.LEFT),
    motive('none', 0),
    motive('moderate', 1),
    motive('heavy', 2),
    crew('driver_hit', 'Driver'),
    crew('commander_hit', 'Commander'),
  ] as Pick<IGameEvent, 'type' | 'payload'>[]);
  const record = settle(battle);

  it('starts its next battle as slow and as hurt as it ended the last', () => {
    const { motive: before } = vehicleState(battle);
    const { motive: after } = vehicleState(open(next(tank, record)));
    expect(before).toMatchObject({
      penaltyMP: 3,
      steeringDamage: ['moderate', 'heavy'],
      driverHits: 1,
      commanderHits: 1,
      crewStunnedPhases: expect.any(Number),
    });
    // A stunned crew has recovered long before the next battle.
    expect(after).toEqual({ ...before, crewStunnedPhases: 0 });
  });

  it('gets one repair without parts for the motive system and each crew position', () => {
    expect(
      tickets(tank, record)
        .filter(({ kind }) => kind === 'component')
        .map(({ componentName, location, expectedHours, partsRequired }) => [
          componentName,
          location,
          expectedHours,
          partsRequired.length,
        ]),
    ).toEqual([
      ['Motive System', 'Left', 4, 0],
      ['Wounded Driver', 'Front', 4, 0],
      ['Wounded Commander', 'Front', 4, 0],
    ]);
  });

  it('moves freely again once the motive system is repaired', () => {
    const [ticket] = tickets(tank, record).filter(
      ({ componentName }) => componentName === 'Motive System',
    );
    const repaired = applyCompletedRepair(record, ticket, undefined, NOW);
    expect(vehicleState(open(next(tank, repaired))).motive).toMatchObject({
      penaltyMP: 0,
      driverHits: 1,
    });
  });

  it('adds later motive damage to the same repair', () => {
    const second = settle(
      play(open(next(tank, record)), [
        struck(VehicleLocation.REAR),
        motive('immobilized', 0),
      ] as Pick<IGameEvent, 'type' | 'payload'>[]),
      record,
      'match-2',
    );
    expect(second.destroyedComponents).toHaveLength(3);
    expect(vehicleState(open(next(tank, second))).motive.immobilized).toBe(
      true,
    );
  });
});

describe("a vehicle's jammed turret", () => {
  const { TURRET, TURRET_2 } = VehicleLocation;
  const turrets = { [TURRET]: 6, [TURRET_2]: 6 };
  const turreted: IGameUnit = {
    ...tank,
    vehicleInit: {
      ...SAMPLE_VEHICLE_INIT,
      armor: { ...SAMPLE_VEHICLE_INIT.armor, ...turrets },
      structure: { ...SAMPLE_VEHICLE_INIT.structure, ...turrets },
    },
    armorByLocation: { ...tank.armorByLocation, ...turrets },
    structureByLocation: { ...tank.structureByLocation, ...turrets },
  };
  const cleared = {
    type: GameEventType.AttackLocked,
    payload: { unitId: tank.id, clearTurretJam: true },
  };
  const after = (...events: object[]) => {
    const battle = play(
      open(turreted),
      events as Pick<IGameEvent, 'type' | 'payload'>[],
    );
    return vehicleState(open(next(turreted, settle(battle)))).turretLock;
  };

  it('turns again in the next battle, cleared or not', () => {
    expect(after(jam(TURRET))).toEqual(after());
    expect(after(jam(TURRET), cleared)).toEqual(after());
    expect(after(jam(TURRET), jam(TURRET_2))).toEqual(after());
  });

  it('stays locked after a second jam of the same turret', () => {
    expect(after(jam(TURRET), cleared, jam(TURRET))).toEqual({
      ...after(),
      primaryLocked: true,
    });
    expect(after(jam(TURRET_2), jam(TURRET), jam(TURRET_2))).toEqual({
      ...after(),
      secondaryLocked: true,
    });
  });

  it('stays locked by a jam recorded before jams could be cleared', () => {
    expect(after(jam(TURRET, false))).toEqual({
      ...after(),
      primaryLocked: true,
    });
  });
});

describe('an aircraft', () => {
  const component = (
    name: Extract<
      AerospaceEvent,
      { type: AerospaceEventType.COMPONENT_DESTROYED }
    >['component'],
  ) => ({
    type: AerospaceEventType.COMPONENT_DESTROYED,
    unitId: fighter.id,
    component: name,
    arc: AerospaceArc.LEFT_WING,
  });
  const start = open(fighter);
  const hit = {
    type: GameEventType.DamageApplied,
    payload: {
      unitId: fighter.id,
      location: AerospaceArc.LEFT_WING,
      damage: 30,
      armorRemaining: 0,
      structureRemaining: 6,
      locationDestroyed: false,
      aerospaceState: {
        ...aircraftState(start),
        armorByArc: { ...SAMPLE_AERO_INIT.armorByArc, leftWing: 0 },
        currentSI: 6,
        engineHits: 1,
        avionicsDamaged: true,
        // One lasting point from the control surfaces, one from a failed
        // control roll that is over with the battle.
        thrustPenalty: 2,
        fuelRemaining: 390,
        crewStunned: true,
      },
      aerospaceEvents: [
        component('engine'),
        component('avionics'),
        component('controlSurfaces'),
        component('fuel'),
        component('crewStunned'),
      ],
    },
  } as Pick<IGameEvent, 'type' | 'payload'>;
  const battle = play(start, [hit]);
  const record = settle(battle);

  it('starts its next battle with its structure, engine, avionics and controls as they were', () => {
    expect(aircraftState(battle)).toMatchObject({ currentSI: 6 });
    expect(aircraftState(open(next(fighter, record)))).toEqual({
      ...aircraftState(start),
      armorByArc: { ...SAMPLE_AERO_INIT.armorByArc, leftWing: 0 },
      currentSI: 6,
      engineHits: 1,
      avionicsDamaged: true,
      avionicsHits: 1,
      thrustPenalty: 1,
    });
  });

  it('gets a repair with a part for each damaged system', () => {
    expect(
      tickets(fighter, record)
        .filter(({ kind }) => kind !== 'armor')
        .map(({ kind, componentName, location, partsRequired }) => [
          kind,
          componentName,
          location,
          partsRequired.map(({ quantity }) => quantity),
        ]),
    ).toEqual([
      ['structure', undefined, 'si', [2]],
      ['component', 'Engine', 'leftWing', [1]],
      ['component', 'Avionics', 'leftWing', [1]],
      ['component', 'Control Surfaces', 'leftWing', [1]],
    ]);
  });

  it('flies on a whole engine once that is replaced', () => {
    const [ticket] = tickets(fighter, record).filter(
      ({ componentName }) => componentName === 'Engine',
    );
    const repaired = applyCompletedRepair(record, ticket, undefined, NOW);
    expect(aircraftState(open(next(fighter, repaired)))).not.toHaveProperty(
      'engineHits',
    );
  });
});

describe("an aircraft after MegaMek's critical table", () => {
  const start = open(fighter);
  const component = (name: string, noLastingDamage?: true) => ({
    type: AerospaceEventType.COMPONENT_DESTROYED,
    unitId: fighter.id,
    component: name,
    arc: AerospaceArc.NOSE,
    ...(noLastingDamage && { noLastingDamage }),
  });
  const critical = (componentType: string, weaponId?: string) => ({
    type: GameEventType.CriticalHitResolved,
    payload: {
      unitId: fighter.id,
      location: 'nose',
      slotIndex: 0,
      componentType,
      componentName: weaponId ? 'Gauss Rifle' : 'Heat Sink',
      effect: `${componentType}_destroyed`,
      destroyed: true,
      ...(weaponId && { weaponId }),
    },
  });
  const battle = play(start, [
    {
      type: GameEventType.DamageApplied,
      payload: {
        unitId: fighter.id,
        location: AerospaceArc.NOSE,
        damage: 5,
        armorRemaining: 0,
        structureRemaining: aircraftState(start).currentSI,
        locationDestroyed: false,
        aerospaceState: { ...aircraftState(start), sensorHits: 1, fcsHits: 1 },
        aerospaceEvents: [
          component('sensor'),
          component('fcs'),
          component('controlSurfaces', true),
          component('gear'),
        ],
      },
    },
    critical('weapon', 'nose-gun'),
    critical('heat_sink'),
  ] as Pick<IGameEvent, 'type' | 'payload'>[]);
  const record = settle(battle);

  it('starts its next battle without the gun and heat sink, sights damaged', () => {
    const later = open(next(fighter, record));
    expect(aircraftState(later)).toMatchObject({
      sensorHits: 1,
      fcsHits: 1,
      thrustPenalty: 0,
    });
    expect(later.currentState.units[fighter.id].componentDamage).toMatchObject({
      weaponsDestroyed: ['nose-gun'],
      heatSinksDestroyed: 1,
    });
  });

  it('repairs only what stays broken', () => {
    expect(
      tickets(fighter, record)
        .filter(({ kind }) => kind === 'component')
        .map(({ componentName }) => componentName),
    ).toEqual(['Sensors', 'Fire Control', 'Gauss Rifle', 'Heat Sink']);
  });
});
