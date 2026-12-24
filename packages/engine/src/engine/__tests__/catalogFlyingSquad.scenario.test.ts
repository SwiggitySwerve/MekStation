/**
 * Flying battle armor and VTOL platoons that land and take off in a player's
 * battle (MegaMek 48fcb2f64, MoveStep.java:2419-2423 and 3376-3379,
 * Entity.java:3037-3083 and 3204-3210).
 */
import type {
  IAttackDeclaredPayload,
  IGameCreatedPayload,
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
import { obstaclesFor } from '@/utils/gameplay/gameSessionSlideUnits';
import { altitudeOrderPatch } from '@/utils/gameplay/movement/altitudeOrder';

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
function changeAltitude(
  battle: ICatalogBattle,
  to: number,
  unitId = 'attacker',
): void {
  battle.session.applyRuntimeMovementState(unitId, {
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
    expect(altitudeOf(battle)).toBe(1);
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

  it('is recorded in the air from the start, and flies over water', () => {
    const battle = moving({ water: [ahead(1), ahead(2)] });

    expect(altitudeOf(battle)).toBe(1);
    expect(capabilityOf(battle)).toMatchObject({
      walkMP: 5,
      jumpMP: 0,
      movementMode: 'vtol',
    });
    expect(walk(battle, 5)).toBeUndefined();
  });
});

describe('landing where others stand', () => {
  /** The landing order over `count` friendly landed squads in the hex. */
  const landingOver = (count: number, source = SYLPH) => {
    const battle = moving({}, source);
    const session = battle.session.getSession();
    const { attacker } = session.currentState.units;
    const others = Array.from({ length: count }, (_, index) => ({
      ...unitOf(landed()),
      id: `friend-${index}`,
      position: attacker.position,
    }));
    const units = Object.fromEntries(
      [...Object.values(session.currentState.units), ...others].map((unit) => [
        unit.id,
        unit,
      ]),
    );
    return altitudeOrderPatch(
      { ...session, currentState: { ...session.currentState, units } },
      battle.session.getGrid(),
      capabilityOf(battle),
      'attacker',
      'down',
    );
  };

  // Compute.java:567-761: two units of a side to a hex, at one level.
  it('is refused where the hex is full', () => {
    expect(landingOver(1)).toMatchObject({ vehicleAltitude: 0 });
    expect(landingOver(2)).toBeUndefined();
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

/** An Atlas `distance` hexes from the squad, both still, in a weapon phase. */
function engaged(
  distance: number,
  land: boolean,
  setting: Setting = {},
  source = SYLPH,
): ICatalogBattle {
  const battle = catalogBattle(ATLAS, distance, source, [], setting);
  toMovement(battle);
  if (land) changeAltitude(battle, 0, 'target');
  battle.nextWeaponPhase();
  return battle;
}

/** The modifiers of the Atlas's shot at the squad, by name. */
function shotModifiers(battle: ICatalogBattle): Record<string, number> {
  const [weapon] = battle.attacker.weapons ?? [];
  const declared = battle
    .fire([weapon.id], [1, 1])
    .events.find(({ type }) => type === GameEventType.AttackDeclared)
    ?.payload as IAttackDeclaredPayload;
  return Object.fromEntries(
    declared.modifiers.map(({ name, value }) => [name, value]),
  );
}

/** Whether the engine takes the order: a leg attack now, others in melee. */
function ordersMelee(
  battle: ICatalogBattle,
  attackType: 'punch' | 'kick' | 'leg-attack',
): boolean {
  if (attackType !== 'leg-attack') {
    battle.session.advancePhase();
    // The other side may have to pass first.
    battle.session.completePhysicalAttack('target');
  }
  return recorded(battle, () =>
    battle.session.applyPhysicalAttack('attacker', 'target', attackType),
  ).some(({ type }) => type === GameEventType.PhysicalAttackDeclared);
}

describe('shots at a squad, in the air and on the ground', () => {
  const shaky = { abilities: { target: ['shaky_stick'] } };

  // Compute.java:3043-3055 and ComputeAbilityMods.java:249-254.
  it.each([
    ['battle armor', SYLPH],
    ['a VTOL platoon', PLATOON],
    ['a beast mount', AERIAL],
  ])('counts %s as airborne only while it flies', (_name, source) => {
    const flying = shotModifiers(engaged(4, false, shaky, source));
    expect(flying['Target Movement (TMM)']).toBe(1);
    expect(flying['Shaky Stick']).toBe(1);

    const down = shotModifiers(engaged(4, true, shaky, source));
    expect(down['Target Movement (TMM)'] ?? 0).toBe(0);
    expect(down['Shaky Stick']).toBeUndefined();
  });
});

describe('melee with a squad, in the air and on the ground', () => {
  // PunchAttackAction.java:142-197 and KickAttackAction.java:242-250.
  it.each([
    ['punched', 'punch', true],
    ['not kicked', 'kick', false],
  ] as const)('a flying squad is %s', (_name, attack, taken) => {
    expect(ordersMelee(engaged(1, false), attack)).toBe(taken);
  });

  it.each([
    ['not punched', 'punch', false],
    ['kicked', 'kick', true],
  ] as const)('a landed squad is %s', (_name, attack, taken) => {
    expect(ordersMelee(engaged(1, true), attack)).toBe(taken);
  });

  // Compute.java:6052-6054: no leg attack from above the 'Mech.
  it.each([
    ['battle armor', SYLPH],
    ['a flying beast mount', AERIAL],
  ])('%s attacks legs only once it has landed', (_name, source) => {
    const flying = catalogBattle(source, 0, ATLAS);
    expect(ordersMelee(flying, 'leg-attack')).toBe(false);

    const down = catalogBattle(source, 0, ATLAS);
    toMovement(down);
    changeAltitude(down, 0);
    down.nextWeaponPhase();
    expect(altitudeOf(down)).toBe(0);
    expect(ordersMelee(down, 'leg-attack')).toBe(true);
  });
});

describe('a battle recorded before squads had an altitude', () => {
  it('replays with none recorded', () => {
    const { id, events } = moving().session.getSession();
    const old = events.map((event) => {
      if (event.type !== GameEventType.GameCreated) return event;
      const opening = event.payload as IGameCreatedPayload;
      return {
        ...event,
        payload: {
          ...opening,
          units: opening.units.map(
            ({ infantryAltitude: _altitude, ...unit }) => unit,
          ),
        },
      };
    });
    const combat = hydrateGameSessionFromEvents(id, old).currentState.units
      .attacker.combatState;

    expect(combat?.kind).toBe('squad');
    expect(combat?.state).not.toHaveProperty('altitude');
  });
});

// TWGameManager.java:5071-5076: a slide meets a unit by its height off the
// ground.
describe('a squad in the way of a slide', () => {
  it.each([
    ['flying', false, 1],
    ['landed', true, 0],
  ] as const)('%s', (_name, land, altitude) => {
    const [squad] = obstaclesFor(
      engaged(4, land).session.getSession(),
      'attacker',
    );
    expect(squad).toMatchObject({ kind: 'infantry', altitude });
  });
});
