/**
 * A 'Mech picks a tree trunk, a girder or a lost limb up out of its own hex and
 * swings it (MegaMek 48fcb2f64, FindClubAction.java, ClubAttackAction.java).
 */
import { COMBAT_DAMAGE_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatDamageBaselineSchemaPack';
import { COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatPhysicalBaselineSchemaPack';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TerrainType,
  type IGameEvent,
  type IGameSession,
  type IHexGrid,
  type ILocationDestroyedPayload,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type ITerrainFeature,
  type IUnitGameState,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { unitWith } from '@/utils/gameplay/__tests__/unitFlagDomain.test-helpers';

import { createLocationDestroyedEvent } from '../../gameEvents';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockAttack,
  lockMovement,
  lockPhysicalAttack,
  rollInitiative,
  startGame,
} from '../../gameSessionCore';
import { appendEvent } from '../../gameSessionEvents';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../../gameSessionPhysical';
import { physicalCriticalLocationEvents } from '../../gameSessionPhysicalCriticals';
import { createHexGrid, setTerrain } from '../../hexGrid';
import { createDiceRoll } from '../../hitLocation';
import { chooseFirstMover } from '../../turnSequence';
import { getEligiblePhysicalAttacks } from '../eligibility';
import { buildPhysicalTerrainContext } from '../terrain';

const HERE = { q: 0, r: 0 };
const NORTH = { q: 0, r: -1 };
const context = {
  attackerTonnage: 65,
  attackerPilotingSkill: 5,
  targetTonnage: 50,
};

const feature = (type: TerrainType, level = 1): ITerrainFeature => ({
  type,
  level,
});
const woods = [feature(TerrainType.HeavyWoods)];

/** The rows for a 'Mech standing in `terrain` with an enemy ahead of it. */
function rows(
  attacker: Partial<IUnitGameState> = {},
  terrain: readonly ITerrainFeature[] = woods,
  extra: Record<string, unknown> = {},
) {
  const options = getEligiblePhysicalAttacks(
    unitWith('a', GameSide.Player, attacker),
    unitWith('t', GameSide.Opponent, {}, NORTH),
    {
      ...context,
      terrainContext: {
        attackerInBuilding: false,
        targetInBuilding: false,
        attackerTerrainFeatures: terrain,
        targetTerrainFeatures: [],
      },
      ...extra,
    },
  );
  const find = (type: string) =>
    options.find((option) => option.attackType === type);
  return {
    find: find('find-club'),
    club: find('club'),
    punch: options.find((option) => option.attackType === 'punch'),
  };
}

const slots = (...names: string[]) =>
  names.map((componentName, slotIndex) => ({
    slotIndex,
    componentName,
    componentType: 'equipment' as const,
    destroyed: false,
  }));
const damaged = (actuator: ActuatorType) => ({
  engineHits: 0,
  gyroHits: 0,
  sensorHits: 0,
  lifeSupport: 0,
  cockpitHit: false,
  actuators: {},
  actuatorsByLocation: { left_arm: { [actuator]: true } },
  weaponsDestroyed: [],
  heatSinksDestroyed: 0,
  jumpJetsDestroyed: 0,
});

describe('when Pick Up Club is offered', () => {
  it('offers it in woods, on medium rubble and over a lost limb', () => {
    expect(rows().find?.toHit).toMatchObject({ finalToHit: 0, allowed: true });
    expect(rows({}, [feature(TerrainType.LightWoods)]).find).toBeDefined();
    expect(rows({}, []).find).toBeUndefined();
    expect(rows({}, [feature(TerrainType.Rubble)]).find).toBeUndefined();
    expect(rows({}, [], { limbsInAttackerHex: 1 }).find?.toHit.finalToHit).toBe(
      0,
    );
  });

  it.each([
    [2, 7],
    [3, 6],
    [4, 5],
    [5, 13],
    [6, 4],
  ])('pulls a girder from level %i rubble on %i', (level, target) => {
    expect(
      rows({}, [feature(TerrainType.Rubble, level)]).find?.toHit.finalToHit,
    ).toBe(target);
  });

  it.each<[string, Partial<IUnitGameState>, Record<string, unknown>?]>([
    ['prone', { prone: true }],
    ['a quad', { isQuad: true }],
    ['an arm gone', { destroyedLocations: ['left_arm'] }],
    ['a shoulder hit', { componentDamage: damaged(ActuatorType.SHOULDER) }],
    ['a hand hit', { componentDamage: damaged(ActuatorType.HAND) }],
    ['a club already', { carriedClub: 'girder' }],
    [
      'a hatchet',
      {
        criticalSlotManifest: {
          right_arm: slots('Shoulder', 'Hand Actuator', 'Hatchet'),
        },
      },
    ],
    ['the no-arms quirk', {}, { unitQuirks: ['no_arms'] }],
    ['an arm weapon fired', {}, { weaponsFiredFromLeftArm: ['laser'] }],
  ])('does not offer it with %s', (_case, attacker, extra = {}) => {
    expect(rows(attacker, woods, extra).find).toBeUndefined();
  });

  it('takes a claw in place of a hand', () => {
    expect(
      rows({
        componentDamage: damaged(ActuatorType.HAND),
        leftArmHasClaw: true,
      }).find,
    ).toBeDefined();
  });
});

describe('a carried club', () => {
  it('is offered only when carried, at -1 and a fifth of the tonnage', () => {
    expect(rows().club).toBeUndefined();
    const { club, punch } = rows({ carriedClub: 'limb' });
    expect(club?.restrictionsFailed).toEqual([]);
    expect(club?.toHit.finalToHit).toBe(punch!.toHit.finalToHit - 1);
    expect(club?.damage.targetDamage).toBe(13);
  });

  it('adds 2 for a lower arm hit, 2 for claws', () => {
    const base = rows({ carriedClub: 'tree' }).club!.toHit.finalToHit;
    expect(
      rows({
        carriedClub: 'tree',
        componentDamage: damaged(ActuatorType.LOWER_ARM),
      }).club?.toHit.finalToHit,
    ).toBe(base + 2);
    expect(
      rows({ carriedClub: 'tree', leftArmHasClaw: true }).club?.toHit
        .finalToHit,
    ).toBe(base + 2);
  });

  it.each<[string, Partial<IUnitGameState>, Record<string, unknown>?]>([
    ['prone', { prone: true }],
    ['an arm gone', { destroyedLocations: ['right_arm'] }],
    ['a hand hit', { componentDamage: damaged(ActuatorType.HAND) }],
    ['an arm weapon fired', {}, { weaponsFiredFromRightArm: ['laser'] }],
  ])('cannot be swung with %s', (_case, attacker, extra = {}) => {
    expect(
      rows({ carriedClub: 'tree', ...attacker }, woods, extra).club
        ?.restrictionsFailed.length,
    ).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// In a sequenced battle: the order, the record of it and the swing.
// ---------------------------------------------------------------------------

const unitContext = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
};

function cold(s: IGameSession): IGameSession {
  const restored = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(s.events)),
  );
  expect(restored.currentState).toEqual(s.currentState);
  return restored;
}

function movementToMelee(session: IGameSession): IGameSession {
  const rolled = rollInitiative(session, undefined, () => 4);
  let s = advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
  for (const id of ['p', 'o']) {
    s = declareMovement(
      s,
      id,
      s.currentState.units[id].position,
      id === 'p' ? HERE : NORTH,
      id === 'p' ? Facing.North : Facing.South,
      MovementType.Walk,
      1,
      0,
    );
    s = lockMovement(s, id);
  }
  s = advancePhase(s);
  return advancePhase(lockAttack(lockAttack(s, 'p'), 'o'));
}

function battle(abilities: string[] = []): IGameSession {
  const units = [turnUnit('p', { pilotSpas: abilities }), turnUnit('o')];
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  return movementToMelee(
    startGame(
      createGameSession(config, units, { id: 'clubs', sequencedTurns: true }),
      GameSide.Player,
    ),
  );
}

const nextMelee = (s: IGameSession) =>
  movementToMelee(advancePhase(advancePhase(advancePhase(s))));

const gridWith = (type: TerrainType, level = 1): IHexGrid =>
  setTerrain(
    createHexGrid({ radius: 8 }),
    HERE,
    JSON.stringify([{ type, level }]),
  );

function declare(
  s: IGameSession,
  attackType: string,
  grid: IHexGrid,
): IGameSession {
  const { p, o } = s.currentState.units;
  return declarePhysicalAttack(s, 'p', 'o', attackType, {
    ...unitContext,
    terrainContext: buildPhysicalTerrainContext(p, o, grid),
  });
}

function resolve(
  s: IGameSession,
  grid: IHexGrid,
  dice: readonly [number, number] = [6, 6],
): IGameSession {
  return resolveAllPhysicalAttacks(
    lockPhysicalAttack(lockPhysicalAttack(s, 'p'), 'o'),
    new Map([['p', unitContext]]),
    () => createDiceRoll(dice[0], dice[1]),
    grid,
  );
}

const last = <T>(s: IGameSession, type: GameEventType): T =>
  s.events.findLast((event) => event.type === type)!.payload as T;
const resolved = (s: IGameSession) =>
  last<IPhysicalAttackResolvedPayload>(s, GameEventType.PhysicalAttackResolved);

function parses(events: readonly IGameEvent[]): void {
  const packs = [
    ...COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK,
    ...COMBAT_DAMAGE_BASELINE_SCHEMA_PACK,
  ];
  for (const event of events) {
    const registration = packs.find((entry) => entry.eventType === event.type);
    if (!registration) continue;
    expect(() =>
      registration.schemas[0].parse(JSON.parse(JSON.stringify(event.payload))),
    ).not.toThrow();
  }
}

describe('picking a club up and swinging it in a battle', () => {
  const grid = gridWith(TerrainType.HeavyWoods);

  it('is the whole melee, aimed at the unit itself, and replays', () => {
    let s = declare(battle(['melee_master']), 'find-club', grid);
    expect(
      last<IPhysicalAttackDeclaredPayload>(
        s,
        GameEventType.PhysicalAttackDeclared,
      ),
    ).toMatchObject({ targetId: 'p', attackType: 'find-club' });
    expect(declare(s, 'punch', grid)).toBe(s);
    expect(declare(s, 'find-club', grid)).toBe(s);
    s = resolve(s, grid);
    expect(resolved(s)).toMatchObject({
      hit: true,
      roll: 0,
      foundClub: 'tree',
    });
    expect(s.currentState.units.p.carriedClub).toBe('tree');
    parses(s.events);
    cold(s);
  });

  it('cannot follow another melee attack', () => {
    const s = declare(battle(['melee_master']), 'punch', grid);
    expect(declare(s, 'find-club', grid)).toBe(s);
  });

  it('loses a tree trunk on a hit and keeps it on a miss', () => {
    const armed = nextMelee(
      resolve(declare(battle(), 'find-club', grid), grid),
    );
    expect(armed.currentState.units.p.carriedClub).toBe('tree');
    const swing = declare(armed, 'club', grid);

    const miss = resolve(swing, grid, [1, 1]);
    expect(resolved(miss).hit).toBe(false);
    expect(miss.currentState.units.p.carriedClub).toBe('tree');

    const hit = resolve(swing, grid);
    expect(resolved(hit)).toMatchObject({
      hit: true,
      damage: 10,
      clubLost: true,
    });
    expect(hit.currentState.units.p.carriedClub).toBeUndefined();
    parses(hit.events);
    cold(hit);
  });

  it('keeps a girder it pulled from the rubble on a 7, and after a hit', () => {
    const rubble = gridWith(TerrainType.Rubble, 2);
    const order = declare(battle(), 'find-club', rubble);
    const short = resolve(order, rubble, [3, 3]);
    expect(resolved(short)).toMatchObject({ hit: false, toHitNumber: 7 });
    expect(short.currentState.units.p.carriedClub).toBeUndefined();

    const armed = nextMelee(resolve(order, rubble, [4, 3]));
    expect(armed.currentState.units.p.carriedClub).toBe('girder');
    const hit = resolve(declare(armed, 'club', rubble), rubble);
    expect(resolved(hit).hit).toBe(true);
    expect(hit.currentState.units.p.carriedClub).toBe('girder');
    cold(hit);
  });

  it('takes a lost limb out of the hex before anything else', () => {
    let s = battle();
    s = appendEvent(
      s,
      createLocationDestroyedEvent({
        gameId: s.id,
        sequence: s.events.length,
        turn: 1,
        phase: s.currentState.phase,
        unitId: 'p',
        location: 'left_leg',
        blownOff: true,
      }),
    );
    expect(s.currentState.limbsInHex).toEqual({ '0,0': 1 });
    s = resolve(declare(s, 'find-club', grid), grid);
    expect(s.currentState.units.p.carriedClub).toBe('limb');
    expect(s.currentState.limbsInHex).toEqual({ '0,0': 0 });
    parses(s.events);
    cold(s);
  });
});

describe('limbs lying in a hex', () => {
  const destroyed = (payload: Partial<ILocationDestroyedPayload>) => {
    const s = battle();
    return appendEvent(
      s,
      createLocationDestroyedEvent({
        gameId: s.id,
        sequence: s.events.length,
        turn: 1,
        phase: s.currentState.phase,
        unitId: 'o',
        location: 'right_torso',
        ...payload,
      }),
    ).currentState.limbsInHex;
  };

  it('counts the arm a destroyed side torso takes with it', () => {
    expect(destroyed({ cascadedTo: 'right_arm' })).toEqual({ '0,-1': 1 });
  });

  it.each<[string, Partial<ILocationDestroyedPayload>]>([
    ['a limb destroyed in place', { location: 'left_arm' }],
    ['a blown-off head', { location: 'head', blownOff: true }],
  ])('counts nothing for %s', (_what, payload) => {
    expect(destroyed(payload)).toBeUndefined();
  });

  it.each([
    ['left_arm', { locationBlownOff: true, headDestroyed: false }],
    ['right_leg', { locationBlownOff: true, headDestroyed: false }],
    ['head', { locationBlownOff: false, headDestroyed: true }],
  ] as const)('marks a blown-off %s', (location, result) => {
    const [, event] = physicalCriticalLocationEvents({
      gameId: 'g',
      sequence: 0,
      turn: 1,
      unitId: 'o',
      location,
      result,
    });
    expect((event.payload as ILocationDestroyedPayload).blownOff).toBe(true);
  });
});
