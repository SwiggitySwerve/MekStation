/**
 * Dodge Maneuver against charges and death from above, MegaMek 48fcb2f64a1b.
 * A dodge is a physical-phase action (TWGameManager.java:10433) and every
 * attack of that phase, charges and death from above included, is worked out
 * afterwards (TWGameManager.java:12192-12245, Compute.java:2907-2910). A
 * player's battle splits that phase around shooting, so the dodge is offered in
 * the early part and lasts for both.
 */
import type {
  IGameEvent,
  IGameUnit,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { pilot, readCatalogUnit } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Jumps 5. */
const WOLVERINE = 'battlemechs/2-star-league/standard/Wolverine WVR-6R';

type MeleeAttack = 'charge' | 'dfa' | 'punch';

interface ISetting {
  readonly attacker?: string;
  readonly abilities?: readonly string[];
  readonly firstMover?: GameSide;
}

/** A player's battle (turns one unit at a time) with the two 10 hexes apart. */
function battle({
  attacker = ATLAS,
  abilities = ['dodge_maneuver'],
  firstMover = GameSide.Player,
}: ISetting = {}) {
  const adapted = (file: string, side: GameSide, id: string) => ({
    ...adaptUnitFromData(readCatalogUnit(file), { side })!,
    id,
  });
  const queue: number[] = [];
  const session = new InteractiveSession(
    20,
    0,
    new SeededRandom(7),
    createMinimalGrid(20),
    [adapted(attacker, GameSide.Player, 'attacker')],
    [adapted(ATLAS, GameSide.Opponent, 'target')],
    [
      pilot('attacker', GameSide.Player),
      { ...pilot('target', GameSide.Opponent), abilities } as IGameUnit,
    ],
    {},
    () => queue.shift() ?? 3,
    [],
    ['elimination'],
    7,
    undefined,
    undefined,
    { sequencedTurns: true },
  );
  const state = () => session.getSession().currentState;

  /** Give every unit its activation, then end the phase. */
  const finishPhase = (act: (id: string) => void = () => {}): string[] => {
    if (state().phase === GamePhase.Initiative) {
      // The player wins initiative and says who goes first.
      queue.push(6, 6, 1, 1);
      session.advancePhase();
      session.advancePhase(firstMover);
      return [];
    }
    const acted: string[] = [];
    for (
      let id = session.getActiveUnitId();
      id;
      id = session.getActiveUnitId()
    ) {
      expect(acted).not.toContain(id);
      acted.push(id);
      act(id);
      if (session.getActiveUnitId() === id) session.passActivation(id);
    }
    session.advancePhase();
    return acted;
  };

  const reach = (phase: GamePhase): void => {
    for (let steps = 0; state().phase !== phase; steps++) {
      expect(steps).toBeLessThan(8);
      finishPhase();
    }
  };

  const move = (
    moves: Readonly<Record<string, readonly [number, MovementType]>>,
  ): void => {
    reach(GamePhase.Movement);
    finishPhase((id) => {
      const step = moves[id];
      if (!step) return;
      const [r, type] = step;
      const { position } = state().units[id];
      session.applyMovement(
        id,
        { q: position.q, r },
        id === 'attacker' ? Facing.North : Facing.South,
        type,
      );
      expect(state().units[id].position.r).toBe(r);
    });
  };

  // Both close in, then the attacker runs or jumps into contact.
  const contact = (type: MovementType): void => {
    move({
      attacker: [2, MovementType.Walk],
      target: [-2, MovementType.Walk],
    });
    move({ attacker: [-1, type] });
    expect(state().phase).toBe(GamePhase.PhysicalAttack);
  };

  const events = <T>(type: GameEventType): T[] =>
    session
      .getSession()
      .events.filter((event: IGameEvent) => event.type === type)
      .map((event) => event.payload as T);

  /** The attacker's attack and the target's dodge, each in its own turn. */
  const meleePhase = (attack?: MeleeAttack, dodge = false): string[] =>
    finishPhase((id) => {
      if (id === 'attacker' && attack) {
        session.applyPhysicalAttack(
          'attacker',
          'target',
          attack,
          attack === 'punch' ? 'rightArm' : undefined,
        );
        session.completePhysicalAttack('attacker');
      }
      if (id === 'target' && dodge) session.giveUnitOrder('target', 'dodge');
    });

  return {
    session,
    state,
    contact,
    reach,
    meleePhase,
    events,
    orders: (id: string) => availableUnitOrders(session.getSession(), id),
  };
}

const resolvedNumber = (
  attack: 'charge' | 'dfa',
  dodge: boolean,
  setting: ISetting = {},
): number => {
  const fight = battle({
    ...setting,
    attacker: attack === 'dfa' ? WOLVERINE : ATLAS,
  });
  fight.contact(attack === 'dfa' ? MovementType.Jump : MovementType.Run);
  fight.meleePhase(attack, dodge);
  const [resolved, ...more] = fight.events<IPhysicalAttackResolvedPayload>(
    GameEventType.PhysicalAttackResolved,
  );
  expect(more).toEqual([]);
  expect(resolved.attackType).toBe(attack);
  return resolved.toHitNumber;
};

describe.each(['charge', 'dfa'] as const)('a dodge against a %s', (attack) => {
  it.each([GameSide.Player, GameSide.Opponent])(
    'adds 2, with the %s side going first',
    (firstMover) => {
      expect(resolvedNumber(attack, true, { firstMover })).toBe(
        resolvedNumber(attack, false, { firstMover }) + 2,
      );
    },
  );
});

describe('a dodge ordered before shooting', () => {
  it('is offered to a dodger an enemy can reach, and to no one else', () => {
    const able = battle({ firstMover: GameSide.Opponent });
    able.contact(MovementType.Run);
    expect(able.session.getActiveUnitId()).toBe('target');
    expect(able.orders('target')).toEqual(['dodge']);

    const unable = battle({ abilities: [] });
    unable.contact(MovementType.Run);
    expect(unable.meleePhase()).toEqual(['attacker']);
  });

  it('is passed by the computer', () => {
    const fight = battle({ firstMover: GameSide.Opponent });
    fight.contact(MovementType.Run);
    fight.session.runAITurn(GameSide.Opponent, 'target');
    expect(fight.session.getActiveUnitId()).toBe('attacker');
  });

  it('still counts after shooting and takes the dodger’s own melee', () => {
    const punch = (dodge: boolean) => {
      const fight = battle();
      fight.contact(MovementType.Run);
      // The attacker keeps its melee for after shooting.
      fight.meleePhase(undefined, dodge);
      fight.reach(GamePhase.PhysicalAttack);
      const acted = fight.meleePhase('punch');
      const [declared] = fight.events<IPhysicalAttackDeclaredPayload>(
        GameEventType.PhysicalAttackDeclared,
      );
      return { fight, acted, toHit: declared.toHitNumber };
    };
    const dodged = punch(true);
    const plain = punch(false);

    expect(dodged.toHit).toBe(plain.toHit + 2);
    expect(plain.acted).toContain('target');
    expect(dodged.acted).toEqual(['attacker']);
    expect(dodged.fight.state().phase).toBe(GamePhase.Heat);
    expect(dodged.fight.state().units.target.isDodging).toBeFalsy();
  });
});
