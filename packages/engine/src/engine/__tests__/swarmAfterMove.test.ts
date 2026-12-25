/** What a swarmed 'Mech's move does to the infantry on it (MegaMek 48fcb2f64). */
import type {
  IDamageAppliedPayload,
  IGameSession,
  IHexGrid,
  IPhysicalAttackDeclaredPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { resolveSwarmDamage } from '@/utils/gameplay/battlearmor/swarmSession';
import { appendShakeOffSwarm } from '@/utils/gameplay/battlearmor/swarmShakeOff';
import {
  createDamageAppliedEvent,
  createGoProneMovementDeclaredEvent,
  createMovementDeclaredEvent,
} from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { adapted, catalogBattle, pilot } from './catalogBattle';

const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

/** A battle in which the infantry has just attached to the Atlas. */
function attached(infantry: string, abilities: readonly string[] = []) {
  const battle = catalogBattle(infantry, 0, undefined, [], {
    abilities: { attacker: abilities },
  });
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  return battle;
}

const swarming = (log: IGameSession): boolean =>
  swarmHostId(log.currentState.units.attacker) === 'target';
const ended = (log: IGameSession) =>
  log.events.find(({ type }) => type === GameEventType.SwarmDismounted)
    ?.payload;

function prone(log: IGameSession): IGameSession {
  const { target } = log.currentState.units;
  return appendEvent(
    log,
    createGoProneMovementDeclaredEvent(
      log.id,
      log.events.length,
      log.currentState.turn,
      'target',
      target.position,
      target.facing,
      1,
    ),
  );
}

/** The Atlas walks two hexes; the board gives them this terrain. */
function walk(
  log: IGameSession,
  terrain: readonly (Parameters<typeof terrainStringFromFeatures>[0] | null)[],
): { log: IGameSession; grid: IHexGrid } {
  const from = log.currentState.units.target.position;
  const path = [0, 1, 2].map((step) => ({ q: from.q, r: from.r + step }));
  const board = createMinimalGrid(20);
  const hexes = new Map(board.hexes);
  terrain.forEach((features, index) => {
    const at = path[index + 1];
    const key = `${at.q},${at.r}`;
    const hex = hexes.get(key);
    if (!hex) throw new Error(`No hex ${key}`);
    if (features)
      hexes.set(key, { ...hex, terrain: terrainStringFromFeatures(features) });
  });
  const event = createMovementDeclaredEvent(
    log.id,
    log.events.length,
    log.currentState.turn,
    'target',
    from,
    path[2],
    Facing.South,
    MovementType.Walk,
    2,
    2,
  );
  return {
    log: appendEvent(log, {
      ...event,
      payload: { ...event.payload, path },
    } as typeof event),
    grid: { ...board, hexes },
  };
}

// MovePathHandler.java:5096-5120: the roll decides whether it falls on them.
describe('dropping prone while swarmed', () => {
  const before = () => prone(attached(SQUAD).session.getSession());

  it('falls on the squad when the roll succeeds', () => {
    const after = resolveSwarmsAfterMovement(before(), { d6Roller: () => 4 });
    expect(swarming(after)).toBe(false);
    expect(ended(after)).toMatchObject({ cause: 'host_fell' });
    expect(
      after.events.some(({ type }) => type === GameEventType.UnitFell),
    ).toBe(true);
    expect(after.currentState.units.target.prone).toBe(true);
  });

  it('goes prone with the squad still on it when the roll fails', () => {
    const after = resolveSwarmsAfterMovement(before(), { d6Roller: () => 1 });
    expect(swarming(after)).toBe(true);
    expect(after.currentState.units.target.prone).toBe(true);
    expect(
      after.events.some(({ type }) => type === GameEventType.UnitFell),
    ).toBe(false);
  });

  it('ends the phase of a battle in turns, though the squad never moved', () => {
    const dice: number[] = [];
    const squad = adapted(SQUAD, GameSide.Player, 'attacker');
    const atlas = adapted(ATLAS, GameSide.Opponent, 'target');
    const battle = new InteractiveSession(
      8,
      0,
      new SeededRandom(7),
      createMinimalGrid(8),
      [squad],
      [atlas],
      [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
      {},
      () => dice.shift() ?? 4,
      [],
      ['elimination'],
      8,
      undefined,
      undefined,
      { sequencedTurns: true },
    );
    /** Everybody passes until this phase. */
    const reach = (phase: GamePhase): void => {
      do {
        for (let id; (id = battle.getActiveUnitId()); )
          battle.passActivation(id);
        battle.advancePhase(
          pendingInitiativeWinner(battle.getSession())
            ? GameSide.Player
            : undefined,
        );
      } while (battle.getState().phase !== phase);
    };
    reach(GamePhase.Movement);
    // The squad has flown to the 'Mech.
    const opening = battle.getSession();
    const { attacker, target } = opening.currentState.units;
    battle.appendEvent(
      createMovementDeclaredEvent(
        opening.id,
        opening.events.length,
        1,
        'attacker',
        attacker.position,
        target.position,
        attacker.facing,
        MovementType.Walk,
        1,
        0,
      ),
    );
    reach(GamePhase.WeaponAttack);
    battle.applyPhysicalAttack('attacker', 'target', 'swarm');
    dice.push(6, 3, 6, 3);
    reach(GamePhase.Movement);
    expect(swarming(battle.getSession())).toBe(true);
    // The squad on the 'Mech has no turn of its own.
    expect(battle.getActiveUnitId()).toBe('target');
    battle.goProne('target');
    battle.advancePhase();
    expect(swarming(battle.getSession())).toBe(false);
    expect(battle.getState().phase).toBe(GamePhase.WeaponAttack);
  });

  it('rolls nothing without a swarm', () => {
    const log = prone(catalogBattle(SQUAD, 0).session.getSession());
    expect(
      resolveSwarmsAfterMovement(log, {
        d6Roller: () => {
          throw new Error('No roll is due');
        },
      }),
    ).toBe(log);
  });
});

// TWGameManager.java:8786-8805, MovePathHandler.java:2028-2045.
describe('a host in deep water or fire', () => {
  const deep = [{ type: TerrainType.Water, level: 2 }];
  const fire = [{ type: TerrainType.Fire, level: 1 }];
  const go = (infantry: string, terrain: Parameters<typeof walk>[1]) => {
    const { log, grid } = walk(
      attached(infantry).session.getSession(),
      terrain,
    );
    return resolveSwarmsAfterMovement(log, { d6Roller: () => 6, grid });
  };

  it('drowns a platoon in any hex it walks through', () => {
    const after = go(PLATOON, [deep, null]);
    expect(ended(after)).toMatchObject({ cause: 'host_in_deep_water' });
    expect(after.currentState.units.attacker.destroyed).toBe(true);
  });

  it('leaves it in water of depth 1, and battle armor in any', () => {
    const shallow = [{ type: TerrainType.Water, level: 1 }];
    expect(swarming(go(PLATOON, [shallow, shallow]))).toBe(true);
    expect(swarming(go(SQUAD, [deep, deep]))).toBe(true);
  });

  it('drives a platoon off in the burning hex it ends in, not battle armor', () => {
    expect(ended(go(PLATOON, [null, fire]))).toMatchObject({
      cause: 'host_in_fire',
    });
    expect(swarming(go(PLATOON, [fire, null]))).toBe(true);
    expect(swarming(go(SQUAD, [null, fire]))).toBe(true);
  });
});

// TWDamageManager.java:2739-2825.
it("sets off the implants of troopers the 'Mech falls on", () => {
  const struck = (abilities: readonly string[]) => {
    const log = prone(attached(PLATOON, abilities).session.getSession());
    const after = resolveSwarmsAfterMovement(log, { d6Roller: () => 4 });
    return after.events
      .slice(log.events.length)
      .filter(
        ({ type, payload }) =>
          type === GameEventType.DamageApplied &&
          (payload as IDamageAppliedPayload).unitId === 'target',
      ).length;
  };
  // Two groups of the fall, then the blast.
  expect(struck([])).toBe(2);
  expect(struck(['suicide_implants'])).toBe(3);
});

it('sets them off when a driver shakes the platoon off too', () => {
  const struck = (abilities: readonly string[]) => {
    const battle = catalogBattle(
      PLATOON,
      0,
      'vehicles/Manticore Heavy Tank',
      [],
      { abilities: { attacker: abilities } },
    );
    battle.session.applyVolley('target', []);
    battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
    battle.load([6, 3, 6, 3]);
    battle.session.advancePhase();
    const log = battle.session.getSession();
    expect(swarming(log)).toBe(true);
    const after = appendShakeOffSwarm(log, {
      unitId: 'target',
      d6Roller: () => 6,
    });
    expect(swarming(after)).toBe(false);
    return after.events
      .slice(log.events.length)
      .some(
        ({ type, payload }) =>
          type === GameEventType.DamageApplied &&
          (payload as IDamageAppliedPayload).unitId === 'target',
      );
  };
  expect(struck([])).toBe(false);
  expect(struck(['suicide_implants'])).toBe(true);
});

// BrushOffAttackAction.java:266-274.
it('is one harder to brush off with magnetic claws', () => {
  const needed = (squad: string) => {
    const battle = attached(squad);
    battle.nextWeaponPhase();
    battle.session.advancePhase();
    battle.session.applyPhysicalAttack(
      'target',
      'attacker',
      'brush-off',
      'rightArm',
    );
    return battle.session
      .getSession()
      .events.flatMap(({ type, payload }) =>
        type === GameEventType.PhysicalAttackDeclared &&
        (payload as IPhysicalAttackDeclaredPayload).attackType === 'brush-off'
          ? [(payload as IPhysicalAttackDeclaredPayload).toHitNumber]
          : [],
      );
  };
  const [bare] = needed(SQUAD);
  expect(needed('battlearmor/Salamander Battle Armor (Sqd5)')).toEqual([
    (bare ?? 0) + 1,
  ]);
});

// Mek.java:3153-3167, TWDamageManager.java:272-283.
it('rolls its critical one location inward where the rolled one is gone', () => {
  const log = attached(SQUAD).session.getSession();
  const maimed = appendEvent(
    log,
    createDamageAppliedEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn: log.currentState.turn,
      phase: log.currentState.phase,
      unitId: 'target',
      location: 'left_torso',
      damage: 53,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
  // A 10 on the swarm table is the left torso; then every die is a 6.
  const dice = [4, 6];
  const after = resolveSwarmDamage(maimed, () => dice.shift() ?? 6);
  expect(
    after.events
      .slice(log.events.length)
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(({ payload }) => (payload as { location: string }).location),
  ).toContain('center_torso');
});
