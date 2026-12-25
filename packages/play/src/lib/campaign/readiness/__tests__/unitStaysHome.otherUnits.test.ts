/**
 * A vehicle, VTOL or aircraft MekHQ calls non-functional (Unit.java:1036-1062)
 * stays home, taken from catalog units through a settled battle.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { IGameEvent, IGameSession, IGameUnit } from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { battleCondition } from '@/lib/campaign/battle/battleCondition';
import { breakParts } from '@/lib/campaign/maintenance/maintenanceDamage';
import { unitMaxStateFromAdapted } from '@/lib/campaign/maxState/unitMaxStateResolver';
import { applyUnitDelta } from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { applyCompletedRepair } from '@/lib/campaign/repair/repairTicketLifecycle';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { whyUnitStaysHome } from '@/types/campaign/unitStaysHome';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { AerospaceArc } from '@/types/unit/AerospaceArcTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  campaignFieldsFamily,
  familyCampaignRefusal,
} from '@/types/unit/CombatUnitFamily';
import { AerospaceEventType } from '@/utils/gameplay/aerospace/events';
import { isWeaponLocationDestroyed } from '@/utils/gameplay/attackLegality';
import {
  appendEvent,
  createGameSession,
} from '@/utils/gameplay/gameSessionCore';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { motiveRollFor } from '@/utils/gameplay/vehicleDamage';

import aresMk3 from '../../../../../../../public/data/units/aerospace/Ares Assault Craft Mk.III.json';
import drake from '../../../../../../../public/data/units/aerospace/Drake Medium Stealth Fighter.json';
import gotha from '../../../../../../../public/data/units/aerospace/Gotha GTHA-100.json';
import lifeBoat from '../../../../../../../public/data/units/aerospace/Life Boat.json';
import stingray from '../../../../../../../public/data/units/aerospace/Stingray F-90.json';
import scorpion from '../../../../../../../public/data/units/vehicles/Scorpion Light Tank.json';
import warrior from '../../../../../../../public/data/units/vehicles/Warrior Attack Helicopter H-7.json';
import { selectUnitReadiness } from '../selectUnitReadiness';

const NOW = '3025-01-05T00:00:00.000Z';
type Event = Pick<IGameEvent, 'type' | 'payload'>;

/** A catalog unit with the game unit a battle opens it as. */
function catalogUnit(data: unknown) {
  const design = adaptUnitFromData(data as never);
  const unit: IGameUnit = baseGameUnit({
    unitType: design.unitType as UnitType,
    vehicleInit: design.vehicleInit,
    aerospaceInit: design.aerospaceInit,
  });
  return {
    design,
    unit,
    limits: unitMaxStateFromAdapted(unit.id, design),
  };
}
type Subject = ReturnType<typeof catalogUnit>;

const tank = catalogUnit(scorpion);
const vtol = catalogUnit(warrior);
const fighter = catalogUnit(stingray);
const conventional = catalogUnit(drake);
// Safe thrust 4: two engine hits use it up.
const slow = catalogUnit(gotha);

function open({ unit }: Subject): IGameSession {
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

/** The campaign record after a battle of these events. */
function fought(
  subject: Subject,
  events: readonly { type: GameEventType; payload: object }[],
): IUnitCombatState {
  const session = events.reduce(
    (next: IGameSession, event) =>
      appendEvent(next, {
        ...(event as Event),
        id: `event-${next.events.length}`,
        gameId: next.id,
        sequence: next.events.length,
        timestamp: NOW,
        turn: 1,
        phase: GamePhase.WeaponAttack,
      }),
    open(subject),
  );
  const [delta] = deriveUnitCombatDeltas(session);
  return applyUnitDelta(
    undefined,
    { ...delta!, side: GameSide.Player },
    'match-1',
    NOW,
    false,
    undefined,
    subject.limits,
  );
}

const struck = (
  { unit, limits }: Subject,
  location: string,
  structureRemaining = limits.maxStructurePerLocation[location],
) => ({
  type: GameEventType.DamageApplied,
  payload: {
    unitId: unit.id,
    location,
    damage: 5,
    armorRemaining: 0,
    structureRemaining,
    locationDestroyed: structureRemaining === 0,
  },
});
const destroyed = ({ unit }: Subject) => ({
  type: GameEventType.UnitDestroyed,
  payload: { unitId: unit.id, cause: 'damage' },
});
const engineCritical = ({ unit }: Subject) => ({
  type: GameEventType.CriticalHitResolved,
  payload: {
    unitId: unit.id,
    location: VehicleLocation.REAR,
    slotIndex: 0,
    componentType: 'engine',
    componentName: 'Engine',
    effect: 'engine_hit',
    destroyed: false,
  },
});

/** Hits on the rotor, each rolled by the engine's own rotor rule. */
function rotorHits(count: number) {
  const session = open(vtol);
  const { combatState } = session.currentState.units[vtol.unit.id]!;
  if (combatState?.kind !== 'vehicle') throw new Error('not a VTOL');
  let { motive } = combatState.state;
  return Array.from({ length: count }, () => {
    const roll = motiveRollFor(
      { ...combatState.state, motive },
      { motiveModifier: 0 },
      {},
    )!;
    motive = { ...motive, penaltyMP: motive.penaltyMP + roll.mpPenalty };
    return [
      struck(vtol, VTOLLocation.ROTOR),
      {
        type: GameEventType.MotiveDamaged,
        payload: {
          unitId: vtol.unit.id,
          severity: roll.severity,
          mpPenalty: roll.mpPenalty,
          rolls: [0, 0],
        },
      },
    ];
  }).flat();
}

/** Rotor damage criticals: each costs 1 cruise MP without a motive hit. */
const rotorCriticals = (count: number) =>
  Array.from({ length: count }, () => ({
    type: GameEventType.CriticalHitResolved,
    payload: {
      unitId: vtol.unit.id,
      location: VTOLLocation.ROTOR,
      slotIndex: 0,
      componentType: 'rotor',
      componentName: 'rotor',
      effect: 'rotor_damage',
      destroyed: false,
    },
  }));

/** Engine hits on an aircraft, as its damage events record them. */
function aircraftHits(subject: Subject, engineHits: number, si?: number) {
  const { combatState } = open(subject).currentState.units[subject.unit.id]!;
  if (combatState?.kind !== 'aero') throw new Error('not an aircraft');
  const currentSI = si ?? combatState.state.currentSI;
  return [
    {
      type: GameEventType.DamageApplied,
      payload: {
        unitId: subject.unit.id,
        location: AerospaceArc.NOSE,
        damage: 5,
        armorRemaining: 0,
        structureRemaining: currentSI,
        locationDestroyed: false,
        aerospaceState: {
          ...combatState.state,
          currentSI,
          engineHits,
          destroyed: engineHits >= 3 || currentSI <= 0,
        },
        aerospaceEvents: Array.from({ length: engineHits }, () => ({
          type: AerospaceEventType.COMPONENT_DESTROYED,
          unitId: subject.unit.id,
          component: 'engine',
          arc: AerospaceArc.NOSE,
        })),
      },
    },
  ];
}

const roster: IRosterUnitProjection = {
  unitId: tank.unit.id,
  unitName: 'Unit',
  chassisVariant: 'Unit',
  pilotId: 'pilot-1',
  readiness: 'Damaged',
};
const reasons = (subject: Subject, state: IUnitCombatState) =>
  selectUnitReadiness({
    unit: { ...roster, unitId: subject.unit.id },
    pilot: {
      pilotId: 'pilot-1',
      pilotName: 'Ari',
      status: CampaignPilotStatus.Active,
    },
    combatState: state,
    maxState: subject.limits,
  }).reasons.map(({ code, message }) => [code, message]);

const launch = (design: IAdaptedUnit, state: IUnitCombatState) => () =>
  battleCondition(design, { name: 'Unit', state, pilotWounds: 0 });

/** Every repair the record asks for, done. */
function repaired(subject: Subject, state: IUnitCombatState) {
  return buildTicketsFromUnitState({
    state,
    maxState: subject.limits,
    matchId: 'match-1',
    createdAt: NOW,
  }).reduce(
    (next, ticket) => applyCompletedRepair(next, ticket, subject.limits, NOW),
    state,
  );
}

/** Stays home with this sentence, and the repairs it asks for end that. */
function expectHomeUntilRepaired(
  subject: Subject,
  state: IUnitCombatState,
  sentence: string,
) {
  expect(whyUnitStaysHome(state, subject.limits)).toBe(sentence);
  expect(launch(subject.design, state)).toThrow();
  const after = repaired(subject, state);
  expect(whyUnitStaysHome(after, subject.limits)).toBeUndefined();
  expect(launch(subject.design, after)).not.toThrow();
}

describe('a tracked tank', () => {
  it('goes out with a hit engine and a motive system that cannot move it', () => {
    const state = fought(tank, [
      struck(tank, VehicleLocation.LEFT),
      {
        type: GameEventType.MotiveDamaged,
        payload: {
          unitId: tank.unit.id,
          severity: 'immobilized',
          mpPenalty: 0,
          rolls: [6, 6],
        },
      },
      engineCritical(tank),
    ]);
    expect(state.destroyedComponents.length).toBeGreaterThan(0);
    expect(whyUnitStaysHome(state, tank.limits)).toBeUndefined();
  });

  it('stays destroyed without its front, and is not told to repair it', () => {
    const state = fought(tank, [
      struck(tank, VehicleLocation.FRONT, 0),
      destroyed(tank),
    ]);
    const sentence = 'The front of this vehicle is gone, so it cannot go out.';
    expect(whyUnitStaysHome(state, tank.limits)).toBe(sentence);
    expect(reasons(tank, state)).toEqual([
      ['unit_destroyed', 'Unit is destroyed and cannot deploy.'],
    ]);
    expect(reasons(tank, { ...state, leftOnField: true })).toEqual([
      ['unit_destroyed', 'Unit was left on the battlefield and is lost.'],
    ]);
    // An older record that still calls such a vehicle able to fight.
    expect(
      reasons(tank, { ...state, combatReady: true }).map(([code]) => code),
    ).toEqual(['unit_stays_home']);
  });

  it('goes out without its turret', () => {
    const state = fought(tank, [
      struck(tank, VehicleLocation.TURRET, 0),
      destroyed(tank),
    ]);
    expect(state.destroyedLocations).toEqual(['Turret']);
    expect(whyUnitStaysHome(state, tank.limits)).toBeUndefined();
  });
});

describe('a VTOL', () => {
  const ENGINE =
    'The engine of this VTOL is hit. Repair it before it goes out.';
  const ROTOR_GONE =
    'The rotor of this VTOL is gone. Repair it before it goes out.';
  const CANNOT_FLY =
    'The rotor of this VTOL can no longer lift it. Repair it before it goes out.';

  it('stays home with a hit engine until it is replaced', () => {
    const state = fought(vtol, [
      struck(vtol, VTOLLocation.REAR),
      engineCritical(vtol),
    ]);
    expect(reasons(vtol, state)).toEqual([['unit_stays_home', ENGINE]]);
    expectHomeUntilRepaired(vtol, state, ENGINE);
  });

  it('stays home once rotor hits leave it no movement', () => {
    const cruise = vtol.design.vehicleInit!.originalCruiseMP;
    expect(
      whyUnitStaysHome(fought(vtol, rotorHits(cruise - 1)), vtol.limits),
    ).toBeUndefined();
    expectHomeUntilRepaired(vtol, fought(vtol, rotorHits(cruise)), CANNOT_FLY);
  });

  it('stays home once hits and rotor damage criticals use up its cruise MP', () => {
    const cruise = vtol.design.vehicleInit!.originalCruiseMP;
    const mixed = (criticals: number) =>
      fought(vtol, [...rotorHits(2), ...rotorCriticals(criticals)]);
    expect(whyUnitStaysHome(mixed(cruise - 3), vtol.limits)).toBeUndefined();
    const state = mixed(cruise - 2);
    // A record kept with limits saved before the cruise MP is not judged.
    const { cruiseMP: _cruiseMP, ...older } = vtol.limits;
    expect(whyUnitStaysHome(state, older)).toBeUndefined();
    expectHomeUntilRepaired(vtol, state, CANNOT_FLY);
  });

  it('goes out fresh from the catalog', () => {
    expect(whyUnitStaysHome(fought(vtol, []), vtol.limits)).toBeUndefined();
  });

  it('stays home after its rotor is destroyed by a critical hit', () => {
    const state = fought(vtol, [
      {
        type: GameEventType.CriticalHitResolved,
        payload: {
          unitId: vtol.unit.id,
          location: VTOLLocation.ROTOR,
          slotIndex: 0,
          componentType: 'rotor',
          componentName: 'Rotor destroyed',
          effect: 'rotor_destroyed',
          destroyed: false,
        },
      },
    ]);
    expectHomeUntilRepaired(vtol, state, CANNOT_FLY);
  });

  it('keeps the destroyed answer without its rotor until rebuilt', () => {
    const state = fought(vtol, [
      struck(vtol, VTOLLocation.ROTOR, 0),
      destroyed(vtol),
    ]);
    expect(reasons(vtol, state).map(([code]) => code)).toEqual([
      'unit_destroyed',
    ]);
    expectHomeUntilRepaired(vtol, state, ROTOR_GONE);
  });

  it('can lose its rotor to a failed maintenance check, and have it rebuilt', () => {
    const broken = breakParts(vtol.limits, undefined, () => 4, '3025-01-05')!;
    expect(broken.state.destroyedLocations).toEqual(['Rotor']);
    expect(whyUnitStaysHome(broken.state, vtol.limits)).toBe(ROTOR_GONE);
    expect(
      whyUnitStaysHome(repaired(vtol, broken.state), vtol.limits),
    ).toBeUndefined();
  });

  /** The unit as a battle opens it in this recorded condition. */
  function openedIn(subject: Subject, state: IUnitCombatState) {
    const campaignCondition = battleCondition(subject.design, {
      name: 'Unit',
      state,
      pilotWounds: 0,
    });
    const session = open({
      ...subject,
      unit: {
        ...subject.unit,
        armorByLocation: subject.design.armor,
        structureByLocation: subject.design.structure,
        ammoConstruction: subject.design.ammoConstruction,
        campaignCondition,
      },
    });
    return session.currentState.units[subject.unit.id]!;
  }

  it('can lose its turret to a failed check, goes out without it, and has it rebuilt', () => {
    const broken = breakParts(tank.limits, undefined, () => 4, '3025-01-05')!;
    expect(broken.state.destroyedLocations).toEqual(['Turret']);
    expect(whyUnitStaysHome(broken.state, tank.limits)).toBeUndefined();
    const unit = openedIn(tank, broken.state);
    expect(unit.destroyed).toBeFalsy();
    const turretGun = tank.design.weapons.find(
      ({ vehicleMountLocation }) => vehicleMountLocation === 'Turret',
    )!;
    expect(isWeaponLocationDestroyed(turretGun, unit)).toBeDefined();
    expect(repaired(tank, broken.state).destroyedLocations).toEqual([]);
  });

  it('can have its sensors, engine and stabilizers damaged, and repaired', () => {
    const broken = breakParts(tank.limits, undefined, () => 1, '3025-01-05')!;
    const unit = openedIn(tank, broken.state);
    expect(unit.componentDamage?.sensorHits).toBe(1);
    expect(unit.combatState).toMatchObject({
      kind: 'vehicle',
      state: { motive: { immobilized: true, engineHits: 1 } },
    });
    expect(
      unit.componentDamage?.vehicleCriticalsByLocation?.Front?.stabilizerHit,
    ).toBe(true);
    expect(repaired(tank, broken.state).destroyedComponents).toEqual([]);
    // A second failure adds to the sensors; nothing else takes another hit.
    const again = breakParts(tank.limits, broken.state, () => 4, '3025-01-06')!;
    expect(openedIn(tank, again.state).componentDamage?.sensorHits).toBe(4);
    expect(again.damages.filter(({ kind }) => kind === 'component')).toEqual([
      { kind: 'component', location: 'Front', points: 1, name: 'Sensor' },
    ]);
  });
});

describe.each([
  ['an aerospace fighter', fighter],
  ['a conventional fighter', conventional],
])('%s', (_kind, aircraft) => {
  const ENGINE =
    'The engine of this aircraft is wrecked. Repair it before it goes out.';

  it('goes out with two engine hits', () => {
    const state = fought(aircraft, aircraftHits(aircraft, 2));
    expect(state.destroyedComponents[0]?.hits).toHaveLength(2);
    expect(whyUnitStaysHome(state, aircraft.limits)).toBeUndefined();
  });

  it('has no movement after three engine hits, until the engine is replaced', () => {
    const state = fought(aircraft, aircraftHits(aircraft, 3));
    expect(reasons(aircraft, state).map(([code]) => code)).toEqual([
      'unit_destroyed',
    ]);
    expectHomeUntilRepaired(aircraft, state, ENGINE);
  });

  it('goes out fresh from the catalog', () => {
    expect(
      whyUnitStaysHome(fought(aircraft, []), aircraft.limits),
    ).toBeUndefined();
  });

  it('cannot go out with no structural integrity', () => {
    const state = fought(aircraft, aircraftHits(aircraft, 0, 0));
    expect(state.currentStructurePerLocation).toEqual({ si: 0 });
    expect(whyUnitStaysHome(state, aircraft.limits)).toBe(
      'The structure of this aircraft is gone, so it cannot go out.',
    );
  });
});

describe('an aircraft with 4 safe thrust', () => {
  const ENGINE =
    'The engine of this aircraft is wrecked. Repair it before it goes out.';

  it('goes out after one engine hit and stays home after two', () => {
    expect(
      whyUnitStaysHome(fought(slow, aircraftHits(slow, 1)), slow.limits),
    ).toBeUndefined();
    const state = fought(slow, aircraftHits(slow, 2));
    // A record kept with limits saved before the safe thrust is not judged.
    const { safeThrust: _safeThrust, ...older } = slow.limits;
    expect(whyUnitStaysHome(state, older)).toBeUndefined();
    expectHomeUntilRepaired(slow, state, ENGINE);
  });
});

describe('a small craft', () => {
  // Safe thrust 3 in the catalog; 2 is what a heavier design would keep.
  const craft = catalogUnit(aresMk3);
  const heavy = catalogUnit({
    ...aresMk3,
    movement: { ...aresMk3.movement, safeThrust: 2, maxThrust: 3 },
  });
  const ENGINE =
    'The engine of this aircraft is wrecked. Repair it before it goes out.';

  it('loses one thrust for each engine hit, where a fighter loses two', () => {
    expect(craft.limits).toMatchObject({
      safeThrust: 3,
      thrustPerEngineHit: 1,
    });
    const state = fought(craft, aircraftHits(craft, 2));
    expect(whyUnitStaysHome(state, craft.limits)).toBeUndefined();
    expect(whyUnitStaysHome(state, { ...slow.limits, safeThrust: 3 })).toBe(
      ENGINE,
    );
  });

  it('stays home once its thrust is used up, until it is repaired', () => {
    const once = fought(heavy, aircraftHits(heavy, 1));
    expect(whyUnitStaysHome(once, heavy.limits)).toBeUndefined();
    expectHomeUntilRepaired(
      heavy,
      fought(heavy, aircraftHits(heavy, 2)),
      ENGINE,
    );
  });

  it('stays home when it is built without thrust', () => {
    const boat = catalogUnit(lifeBoat);
    expect(whyUnitStaysHome(fought(boat, []), boat.limits)).toBe(
      'This aircraft has no thrust, so it cannot go out.',
    );
  });
});

describe('a ProtoMech', () => {
  it('fights in skirmishes only, so a campaign keeps no damage to judge', () => {
    expect(campaignFieldsFamily('protomechs')).toBe(false);
    expect(familyCampaignRefusal('Minotaur', 'protomechs')).toBe(
      'Minotaur: ProtoMechs cannot fight in a campaign.',
    );
  });
});
