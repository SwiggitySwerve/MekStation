/**
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 *
 * Sequenced physical displacement reads occupancy from the live unit
 * positions at each resolution. The stored terrain grid carries stale or
 * null occupant ids. Domino chains follow MegaMek 48fcb2f64
 * Compute.java:972-1031 (isValidDisplacement recurses into the unit returned
 * by stackingViolation, Compute.java:1023-1028, which scans the live entities
 * in the hex, Compute.java:638). A sequenced match never ends a displacement
 * with two independent ground units in one hex.
 */
import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  type IGameSession,
  type IHexCoordinate,
  type IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import { createMovementDeclaredEvent } from '../gameEvents';
import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '../gameSessionActivation';
import {
  advancePhase,
  canAdvancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockAttack,
  lockMovement,
  lockPhysicalAttack,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { appendEvent } from '../gameSessionEvents';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../gameSessionPhysical';
import { createHexGrid } from '../hexGrid';
import { createDiceRoll } from '../hitLocation';
import { isMovementOccupant } from '../movement/stacking';
import { translateHex } from '../physicalAttacks';
import {
  isAdjacentEnemy,
  participatesInPhysicalWindow,
} from '../physicalTiming';
import { chooseFirstMover } from '../turnSequence';
import { isPhaseActivationEligible } from '../unitOperability';

const ctx = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};
const hit = () => createDiceRoll(6, 6);
const miss = () => createDiceRoll(1, 1);
// Hits the arm (location 10), so the first charge target stays on the field.
const survivableHit = () => createDiceRoll(5, 5);
// The stored terrain grid: every occupantId is null.
const staleGrid = () => createHexGrid({ radius: 6 });

interface IPlacement {
  readonly id: string;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly type?: Move;
}

function cold(session: IGameSession): IGameSession {
  const restored = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(restored.currentState).toEqual(session.currentState);
  return restored;
}

function battle(placements: readonly IPlacement[]): IGameSession {
  const units = placements.map(({ id }) => turnUnit(id));
  const config = {
    mapRadius: 6,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const started = startGame(
    createGameSession(config, units, { id: 'displace', sequencedTurns: true }),
    Side.Player,
  );
  let s = advancePhase(
    chooseFirstMover(
      rollInitiative(started, undefined, () => 4),
      Side.Player,
      Side.Player,
    ),
  );
  for (const { id, to, facing, type } of placements) {
    const actor = s.currentState.units[id];
    // Include deliberately shared recovery positions. A new ground order
    // cannot create them, so replay the placement record itself here.
    s = appendEvent(
      s,
      createMovementDeclaredEvent(
        s.id,
        s.events.length,
        s.currentState.turn,
        id,
        actor.position,
        to,
        facing,
        type ?? Move.Walk,
        3,
        1,
      ),
    );
    s = lockMovement(s, id);
  }
  return advancePhase(s);
}

function earlyStrike(
  placements: readonly IPlacement[],
  strikes: readonly (readonly [string, string, string])[],
): IGameSession {
  let s = battle(placements);
  expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
  for (const [attacker, target, kind] of strikes) {
    const next = declarePhysicalAttack(s, attacker, target, kind, ctx);
    expect(next.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
    s = lockPhysicalAttack(next, attacker);
  }
  return s;
}

function resolve(s: IGameSession, roll = hit): IGameSession {
  const contexts = new Map(
    Object.keys(s.currentState.units).map((id) => [id, ctx]),
  );
  return cold(resolveAllPhysicalAttacks(s, contexts, roll, staleGrid()));
}

function at(s: IGameSession, id: string): IHexCoordinate {
  const { q, r } = s.currentState.units[id].position;
  return { q, r };
}

function expectNoSharedHexes(s: IGameSession): void {
  const seen = new Map<string, string>();
  for (const unit of Object.values(s.currentState.units)) {
    if (!isMovementOccupant(unit)) continue;
    const key = `${unit.position.q},${unit.position.r}`;
    expect([key, seen.get(key)]).toEqual([key, undefined]);
    seen.set(key, unit.id);
  }
}

function resolvedPayloads(s: IGameSession): IPhysicalAttackResolvedPayload[] {
  return s.events
    .filter((event) => event.type === Event.PhysicalAttackResolved)
    .map((event) => event.payload as IPhysicalAttackResolvedPayload);
}

const north = (q: number, r: number) => ({ q, r });
const attacker = (type: Move): IPlacement => ({
  id: 'p',
  to: north(0, 0),
  facing: Facing.North,
  type,
});
const target: IPlacement = { id: 'o', to: north(0, -1), facing: Facing.South };

describe('sequenced physical displacement reads live occupancy', () => {
  it('dominoes a blocker behind a charged target although the stored grid is empty', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          target,
          { id: 'o2', to: north(0, -2), facing: Facing.South },
        ],
        [['p', 'o', 'charge']],
      ),
    );
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'o2')).toEqual(north(0, -3));
    expect(at(s, 'p')).toEqual(north(0, -1));
    expect(resolvedPayloads(s)[0].displacements?.map((d) => d.reason)).toEqual([
      'charge',
      'domino',
      'charge',
    ]);
    expectNoSharedHexes(s);
  });

  it('never moves a charged target into a hex already holding two units', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          target,
          { id: 'o2', to: north(0, -2), facing: Facing.South },
          { id: 'o3', to: north(0, -2), facing: Facing.South },
        ],
        [['p', 'o', 'charge']],
      ),
    );
    expect(at(s, 'o')).toEqual(north(0, -1));
    expect(at(s, 'p')).toEqual(north(0, 0));
    expect(resolvedPayloads(s)[0].displacements).toBeUndefined();
  });

  it('sends a missed charger to the free side hex instead of a stacked one', () => {
    const left = translateHex(north(0, 0), Facing.Northwest);
    const right = translateHex(north(0, 0), Facing.Northeast);
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          target,
          { id: 'o2', to: left, facing: Facing.South },
          { id: 'o3', to: left, facing: Facing.South },
        ],
        [['p', 'o', 'charge']],
      ),
      miss,
    );
    expect(resolvedPayloads(s)[0].hit).toBe(false);
    expect(at(s, 'p')).toEqual(right);
    expect(at(s, 'o2')).toEqual(left);
  });

  it('dominoes the blocker in the DFA displacement hex', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Jump),
          target,
          { id: 'o2', to: north(0, -2), facing: Facing.South },
        ],
        [['p', 'o', 'dfa']],
      ),
    );
    expect(resolvedPayloads(s)[0].hit).toBe(true);
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'o2')).toEqual(north(0, -3));
    expect(at(s, 'p')).toEqual(north(0, -1));
    expectNoSharedHexes(s);
  });

  it('keeps a missed DFA target off its live friendly and still drops the attacker', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Jump),
          target,
          { id: 'o2', to: north(0, -2), facing: Facing.South },
        ],
        [['p', 'o', 'dfa']],
      ),
      miss,
    );
    expect(resolvedPayloads(s)[0].hit).toBe(false);
    expect(at(s, 'o2')).toEqual(north(0, -2));
    expect(at(s, 'o')).not.toEqual(north(0, -2));
    expect(at(s, 'p')).toEqual(north(0, -1));
    expect(s.currentState.units.p.prone).toBe(true);
    expectNoSharedHexes(s);
  });

  it('holds a charger in place when another unit remains in the target hex', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          target,
          { id: 'o3', to: north(0, -1), facing: Facing.South },
        ],
        [['p', 'o', 'charge']],
      ),
    );
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'o3')).toEqual(north(0, -1));
    expect(at(s, 'p')).toEqual(north(0, 0));
  });

  it('reprojects occupancy before each resolution in one window', () => {
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          target,
          { id: 'p2', to: north(0, -4), facing: Facing.South, type: Move.Run },
          { id: 'o2', to: north(0, -3), facing: Facing.North },
        ],
        [
          ['p', 'o', 'charge'],
          ['p2', 'o2', 'charge'],
        ],
      ),
      survivableHit,
    );
    expect(s.currentState.units.o.destroyed).toBe(false);
    expect(at(s, 'o2')).toEqual(north(0, -2));
    expect(at(s, 'p2')).toEqual(north(0, -3));
    expect(at(s, 'o')).toEqual(north(0, -1));
    expect(at(s, 'p')).toEqual(north(0, 0));
    expectNoSharedHexes(s);
  });

  // @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
  it.each([
    ['dfa', Move.Jump],
    ['charge', Move.Run],
  ] as const)(
    'voids a %s when the first charge displaced its target, without applying miss effects',
    (kind, type) => {
      const secondHex = north(1, -1);
      const s = resolve(
        earlyStrike(
          [
            attacker(Move.Run),
            target,
            { id: 'p2', to: secondHex, facing: Facing.Northwest, type },
          ],
          [
            ['p', 'o', 'charge'],
            ['p2', 'o', kind],
          ],
        ),
        survivableHit,
      );
      const [first, second] = resolvedPayloads(s);
      expect(first.hit).toBe(true);
      expect(second).toMatchObject({
        attackerId: 'p2',
        hit: false,
        location: 'TargetNotAdjacent',
      });
      expect(second.displacements).toBeUndefined();
      expect(at(s, 'o')).toEqual(north(0, -2));
      expect(at(s, 'p2')).toEqual(secondHex);
      expect(
        s.events.some((e) => e.actorId === 'p2' && e.type === Event.UnitFell),
      ).toBe(false);
      expectNoSharedHexes(s);
    },
  );

  // @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
  it('voids a charge whose attacker the first charge displaced, and spends its melee slot for the turn', () => {
    // p acts first and charges o north to (0,-2). o's own charge on p2 at
    // (1,-1) is then two hexes away. o2 gives the ordinary window an
    // unrelated adjacent pair.
    const strandedTarget = translateHex(north(0, -1), Facing.Southeast);
    const s = resolve(
      earlyStrike(
        [
          attacker(Move.Run),
          {
            id: 'o',
            to: north(0, -1),
            facing: Facing.Southeast,
            type: Move.Run,
          },
          { id: 'p2', to: strandedTarget, facing: Facing.Northwest },
          {
            id: 'o2',
            to: translateHex(strandedTarget, Facing.Southeast),
            facing: Facing.Northwest,
          },
        ],
        [
          ['p', 'o', 'charge'],
          ['o', 'p2', 'charge'],
        ],
      ),
      survivableHit,
    );
    const [first, second] = resolvedPayloads(s);
    expect(first).toMatchObject({ attackerId: 'p', targetId: 'o', hit: true });
    expect(second).toMatchObject({
      attackerId: 'o',
      targetId: 'p2',
      hit: false,
      roll: 0,
      location: 'TargetNotAdjacent',
    });
    expect(second.displacements).toBeUndefined();
    expect(at(s, 'p')).toEqual(north(0, -1));
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'p2')).toEqual(strandedTarget);
    // The void resolution is the final event and changes neither unit.
    expect(s.events.at(-1)?.payload).toEqual(second);
    const beforeVoid = hydrateGameSessionFromEvents(s.id, s.events.slice(0, -1))
      .currentState.units;
    for (const id of ['o', 'p2']) {
      const { position, facing, prone, destroyed } = s.currentState.units[id];
      expect({ position, facing, prone, destroyed }).toEqual({
        position: beforeVoid[id].position,
        facing: beforeVoid[id].facing,
        prone: beforeVoid[id].prone,
        destroyed: beforeVoid[id].destroyed,
      });
    }
    expect(
      s.events.some(
        (e) =>
          (e.actorId === 'o' || e.actorId === 'p2') &&
          e.type === Event.UnitFell,
      ),
    ).toBe(false);
    expectNoSharedHexes(s);

    let w = advancePhase(s);
    expect(w.currentState.phase).toBe(Phase.WeaponAttack);
    for (let id = getActivePhaseUnitId(w); id; id = getActivePhaseUnitId(w))
      w = lockAttack(w, id);
    let late = cold(advancePhase(w));
    expect(late.currentState.phase).toBe(Phase.PhysicalAttack);
    // o is still a live, eligible unit next to p, so only its spent early
    // declaration keeps it out of the ordinary window.
    const o = late.currentState.units.o;
    expect(isPhaseActivationEligible(o)).toBe(true);
    expect(isAdjacentEnemy(o, late.currentState.units.p)).toBe(true);
    expect(participatesInPhysicalWindow(late, o, false)).toBe(false);
    expect(getPhaseActivationOrder(late)).toEqual(['p2', 'o2']);
    expect(getActivePhaseUnitId(late)).toBe('p2');
    expect(declarePhysicalAttack(late, 'o', 'p', 'punch', ctx)).toBe(late);
    late = cold(lockPhysicalAttack(late, 'p2'));
    expect(getActivePhaseUnitId(late)).toBe('o2');
    expect(declarePhysicalAttack(late, 'o', 'p', 'punch', ctx)).toBe(late);
    late = cold(lockPhysicalAttack(late, 'o2'));
    expect(getActivePhaseUnitId(late)).toBeNull();
    expect(canAdvancePhase(late)).toBe(true);
    expect(declarePhysicalAttack(late, 'o', 'p', 'punch', ctx)).toBe(late);
    expect(lockPhysicalAttack(late, 'o')).toBe(late);
  });

  it('dominoes a blocker behind a pushed target in the closing window', () => {
    let s = battle([
      attacker(Move.Walk),
      target,
      { id: 'o2', to: north(0, -2), facing: Facing.South },
    ]);
    expect(s.currentState.phase).toBe(Phase.WeaponAttack);
    s = advancePhase(lockAttack(lockAttack(lockAttack(s, 'p'), 'o'), 'o2'));
    s = declarePhysicalAttack(s, 'p', 'o', 'push', ctx);
    expect(s.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
    s = resolve(lockPhysicalAttack(lockPhysicalAttack(s, 'p'), 'o'));
    expect(resolvedPayloads(s)[0].hit).toBe(true);
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'o2')).toEqual(north(0, -3));
    expect(at(s, 'p')).toEqual(north(0, -1));
    expectNoSharedHexes(s);
  });

  // MegaMek 48fcb2f64 TWGameManager.java:9737-9750.
  it.each([
    ['drops', 2, 15],
    ['steps down', 1, undefined],
  ])('a unit pushed off a ledge %s at %i level(s)', (_label, ledge, damage) => {
    const grid = createHexGrid({ radius: 6 });
    for (const key of ['0,0', '0,-1']) {
      const hex = grid.hexes.get(key);
      if (hex) grid.hexes.set(key, { ...hex, elevation: ledge });
    }
    const contexts = new Map(['p', 'o'].map((id) => [id, ctx]));
    let s = battle([attacker(Move.Walk), target]);
    s = advancePhase(lockAttack(lockAttack(s, 'p'), 'o'));
    s = declarePhysicalAttack(s, 'p', 'o', 'push', ctx);
    s = cold(
      resolveAllPhysicalAttacks(
        lockPhysicalAttack(lockPhysicalAttack(s, 'p'), 'o'),
        contexts,
        survivableHit,
        grid,
      ),
    );
    expect(at(s, 'o')).toEqual(north(0, -2));
    const falls = s.events.filter((event) => event.type === Event.UnitFell);
    expect(falls.map((event) => event.payload)).toMatchObject(
      damage === undefined ? [] : [{ unitId: 'o', fallDamage: damage }],
    );
    expect(s.currentState.units.o.prone ?? false).toBe(damage !== undefined);
  });
});

describe('legacy physical displacement', () => {
  it('keeps the recorded stale-grid outcome for matches without sequenced turns', () => {
    const placements = [
      attacker(Move.Run),
      target,
      { id: 'o2', to: north(0, -2), facing: Facing.South },
    ];
    const units = placements.map(({ id }) => turnUnit(id));
    const config = {
      mapRadius: 6,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 12,
    };
    let s = advancePhase(
      rollInitiative(
        startGame(
          createGameSession(config, units, { id: 'legacy' }),
          Side.Player,
        ),
        Side.Player,
        () => 4,
      ),
    );
    for (const { id, to, facing, type } of placements) {
      const actor = s.currentState.units[id];
      s = declareMovement(
        s,
        id,
        actor.position,
        to,
        facing,
        type ?? Move.Walk,
        3,
        1,
      );
      s = lockMovement(s, id);
    }
    s = advancePhase(s);
    for (const { id } of placements) s = lockAttack(s, id);
    s = advancePhase(s);
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    s = declarePhysicalAttack(s, 'p', 'o', 'charge', {
      ...ctx,
      attackerRanThisTurn: true,
    });
    expect(s.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
    s = resolve(s);
    expect(resolvedPayloads(s)[0].displacements?.map((d) => d.unitId)).toEqual([
      'o',
      'p',
    ]);
    expect(at(s, 'o')).toEqual(north(0, -2));
    expect(at(s, 'o2')).toEqual(north(0, -2));
  });
});
