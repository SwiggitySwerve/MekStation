/**
 * Flying battle armor and VTOL platoons that land and take off in a player's
 * battle (MegaMek 48fcb2f64, MoveStep.java:2419-2423 and 3376-3379,
 * Entity.java:3037-3083 and 3204-3210).
 */
import type {
  IHexCoordinate,
  IMovementDeclaredPayload,
  IRuntimeMovementStateChangedPayload,
} from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { adapted, catalogBattle, type ICatalogBattle } from './catalogBattle';

const SYLPH = 'battlearmor/Sylph Battle Armor (Sqd4)';
const PLATOON =
  'infantry/vtol-infantry-hachiman-taro-enterprise-extraction-force';
const AERIAL = 'infantry/beast-infantry-aerial';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const COBRA = 'vehicles/Cobra VTOL Transport (Fusion)';

type Setting = NonNullable<Parameters<typeof catalogBattle>[4]>;

const unitOf = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units.attacker;

/** Where the attacker stands when the battle opens seven hexes apart. */
const HOME = unitOf(catalogBattle(SYLPH, 7, ATLAS)).position;

/** The hex `steps` ahead of the attacker, which faces north. */
const ahead = (steps: number): IHexCoordinate => ({
  q: HOME.q,
  r: HOME.r - steps,
});

function toMovement(battle: ICatalogBattle): void {
  do battle.session.advancePhase();
  while (battle.session.getSession().currentState.phase !== GamePhase.Movement);
}

/** A battle in its Movement phase, the attacker at `HOME`. */
function moving(setting: Setting = {}, source = SYLPH): ICatalogBattle {
  const battle = catalogBattle(source, 7, ATLAS, [], setting);
  expect(unitOf(battle).position).toEqual(HOME);
  toMovement(battle);
  return battle;
}

/** The order as the screen's Climb and Descend buttons give it. */
function changeAltitude(battle: ICatalogBattle, to: number): void {
  battle.session.applyRuntimeMovementState('attacker', {
    source: 'altitude_control_action',
    vehicleAltitude: to,
    altitudeControlStepCount: 1,
    altitudeControlMpCost: 1,
  });
}

/** The events one order records. */
function recorded(battle: ICatalogBattle, order: () => void) {
  const from = battle.session.getSession().events.length;
  order();
  return battle.session.getSession().events.slice(from);
}

const altitudeOf = (battle: ICatalogBattle) => {
  const combat = unitOf(battle).combatState;
  return combat?.kind === 'squad' || combat?.kind === 'platoon'
    ? combat.state.altitude
    : undefined;
};

const capabilityOf = (battle: ICatalogBattle) =>
  battle.session.getMovementCapability('attacker');

/** Walk straight ahead; the reason the order was refused, else undefined. */
function walk(battle: ICatalogBattle, steps: number): string | undefined {
  const events = recorded(battle, () =>
    battle.session.applyMovement(
      'attacker',
      {
        q: unitOf(battle).position.q,
        r: unitOf(battle).position.r - steps,
      },
      Facing.North,
      MovementType.Walk,
    ),
  );
  const refused = events.find(
    ({ type }) => type === GameEventType.MovementInvalid,
  );
  return refused ? JSON.stringify(refused.payload) : undefined;
}

/** A squad that landed last turn, in this turn's Movement phase. */
function landed(setting: Setting = {}, source = SYLPH): ICatalogBattle {
  const battle = moving(setting, source);
  changeAltitude(battle, 0);
  battle.session.applyMovement(
    'attacker',
    HOME,
    Facing.North,
    MovementType.Stationary,
  );
  toMovement(battle);
  return battle;
}

describe('a flying squad that lands', () => {
  it('pays 1 MP to land, and may still walk one hex', () => {
    const battle = moving();
    changeAltitude(battle, 0);

    expect(altitudeOf(battle)).toBe(0);
    expect(unitOf(battle).pendingAltitudeControlMpCost).toBe(1);
    expect(walk(battle, 2)).toBeDefined();
    const events = recorded(battle, () => walk(battle, 1));
    const move = events.find(
      ({ type }) => type === GameEventType.MovementDeclared,
    )?.payload as IMovementDeclaredPayload;
    // One hex and the landing, charged once.
    expect(move.mpUsed).toBe(2);
    expect(unitOf(battle).position).toEqual(ahead(1));
    expect(unitOf(battle).pendingAltitudeControlMpCost).toBeUndefined();
  });

  it('then walks on its 1 ground MP, and may enter woods', () => {
    const battle = landed({ woods: [ahead(1)] });

    expect(capabilityOf(battle)).toMatchObject({
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
    });
    expect(walk(battle, 2)).toBeDefined();
    expect(walk(battle, 1)).toBeUndefined();
    expect(unitOf(battle).position).toEqual(ahead(1));
  });

  it('cannot walk into water', () => {
    const battle = landed({ water: [ahead(1)] });
    expect(walk(battle, 1)).toContain('Water blocks infantry movement');
  });

  it.each([
    ['woods', { woods: [HOME] }],
    ['water', { water: [HOME] }],
  ] as const)('cannot descend into %s', (_terrain, setting) => {
    const battle = moving(setting);

    expect(recorded(battle, () => changeAltitude(battle, 0))).toEqual([]);
    expect(altitudeOf(battle)).toBeUndefined();
    expect(capabilityOf(battle)?.walkMP).toBe(5);
  });

  it('takes off and flies on its 5 MP, less the step up', () => {
    const battle = landed();
    changeAltitude(battle, 1);

    expect(altitudeOf(battle)).toBe(1);
    expect(capabilityOf(battle)).toMatchObject({ walkMP: 5, jumpMP: 0 });
    expect(walk(battle, 5)).toBeDefined();
    expect(walk(battle, 4)).toBeUndefined();
    expect(unitOf(battle).position).toEqual(ahead(4));
  });

  it('refuses an order to climb higher, or one while it flies already', () => {
    const battle = moving();

    expect(recorded(battle, () => changeAltitude(battle, 2))).toEqual([]);
    expect(recorded(battle, () => changeAltitude(battle, 1))).toEqual([]);
    changeAltitude(battle, 0);
    expect(recorded(battle, () => changeAltitude(battle, -1))).toEqual([]);
  });

  it('charges only what the step costs, whatever the order says', () => {
    const battle = moving();
    battle.session.applyRuntimeMovementState('attacker', {
      source: 'altitude_control_action',
      vehicleAltitude: 0,
      altitudeControlStepCount: 0,
      altitudeControlMpCost: 0,
    });
    expect(unitOf(battle).pendingAltitudeControlMpCost).toBe(1);
  });

  it('flies over water as before while no altitude is recorded', () => {
    const battle = moving({ water: [ahead(1), ahead(2)] });

    expect(altitudeOf(battle)).toBeUndefined();
    expect(capabilityOf(battle)).toMatchObject({
      walkMP: 5,
      jumpMP: 0,
      movementMode: 'vtol',
    });
    expect(walk(battle, 5)).toBeUndefined();
  });
});

describe('VTOL platoons and beast mounts', () => {
  it.each([
    ['a microcopter platoon', PLATOON, 1, 5],
    ['an aerial beast mount', AERIAL, 0, 6],
  ] as const)('lands %s and walks', (_name, source, landedMP, flying) => {
    const unit = adapted(source, GameSide.Player, 'attacker');
    expect([unit.landedMP, unit.walkMP]).toEqual([landedMP, flying]);

    const battle = landed({}, source);
    expect(altitudeOf(battle)).toBe(0);
    // Infantry may always walk one hex (MoveStep.java:2580).
    expect(walk(battle, 2)).toBeDefined();
    expect(walk(battle, 1)).toBeUndefined();
  });
});

describe('the altitude order of a VTOL', () => {
  const climbs = (battle: ICatalogBattle, to: number) =>
    recorded(battle, () => changeAltitude(battle, to));

  it('refuses a climb of more than one level', () => {
    const battle = moving({}, COBRA);
    const altitude = () => {
      const combat = unitOf(battle).combatState;
      return combat?.kind === 'vehicle' ? combat.state.altitude : undefined;
    };
    const start = altitude() ?? 0;

    expect(climbs(battle, start + 3)).toEqual([]);
    expect(climbs(battle, start + 1)).toHaveLength(1);
    expect(altitude()).toBe(start + 1);
  });

  it('climbs no further than its flank MP pays for', () => {
    const battle = moving({}, COBRA);
    const flank = capabilityOf(battle)?.runMP ?? 0;
    expect(flank).toBeGreaterThan(0);
    for (let level = 0; level < flank + 3; level++) {
      battle.session.changeAltitude('attacker', 'up');
    }
    expect(unitOf(battle).pendingAltitudeControlMpCost).toBe(flank);
  });

  it('replays a recorded altitude of any size as it was written', () => {
    const battle = moving({}, COBRA);
    const patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'> = {
      source: 'scenario_setup',
      vehicleAltitude: 3,
    };
    battle.session.applyRuntimeMovementState('attacker', patch);
    const { id, events, currentState } = battle.session.getSession();
    // An old log names the order as the source of any altitude.
    const old = events.map((event) =>
      event.type === GameEventType.RuntimeMovementStateChanged
        ? {
            ...event,
            payload: { ...event.payload, source: 'altitude_control_action' },
          }
        : event,
    ) as typeof events;

    expect(
      hydrateGameSessionFromEvents(id, old).currentState.units.attacker,
    ).toEqual(currentState.units.attacker);
  });
});
