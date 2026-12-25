/** The computer marks with TAG for a friend's homing rounds, and fires them. */
import type { IAIUnitState } from '@/simulation/ai/types';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { chooseArtilleryOrder } from '@/simulation/ai/artilleryOrders';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttackRunner';
import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IHexAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { runAttackPhase as runSessionAttacks } from '../GameEngine.phases';
import { adapted, catalogBattle, type ICatalogBattle } from './catalogBattle';

/** One Arrow IV launcher with standard and homing rounds. */
const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A C3 master is a TAG that reaches 15 hexes. */
const TAGGER = 'battlemechs/4-clan-invasion/advanced/Atlas AS7-CM';

const grid = createMinimalGrid(20);
const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

const weaponsOf = (battle: ICatalogBattle) =>
  new Map([
    ['attacker', battle.attacker.weapons],
    ['target', battle.target.weapons],
    ['friend', adapted(TAGGER, GameSide.Player, 'friend').weapons],
  ]);

const of = <Payload>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

const tagIds = (battle: ICatalogBattle) =>
  weaponsOf(battle)
    .get('friend')!
    .filter(({ name }) => /C3 Master/.test(name))
    .map(({ id }) => id);

/** The TAG the friend declares at the target. */
function friendFires(battle: ICatalogBattle) {
  const weapons = weaponsOf(battle);
  const project = (id: string): IAIUnitState =>
    toAIUnitState(state(battle).units[id], weapons.get(id)!, 4);
  const enemies = [project('target')];
  const plan = new BotPlayer(new SeededRandom(1)).playAttackPhase(
    withAttackSight(project('friend'), enemies, grid, {
      currentState: state(battle),
      events: battle.session.getSession().events,
    }),
    enemies,
    undefined,
    grid,
  );
  return (plan?.payload.weapons ?? []).filter((id) =>
    tagIds(battle).includes(id),
  );
}

describe('the computer with homing Arrow IV', () => {
  it('marks a target for a friend with homing rounds, and only then', () => {
    expect(
      friendFires(catalogBattle(ATLAS_C3, 10, ATLAS, [], { friend: TAGGER })),
    ).toHaveLength(1);
    expect(
      friendFires(catalogBattle(ATLAS, 10, ATLAS, [], { friend: TAGGER })),
    ).toEqual([]);
  });

  it('marks a target its guns do not reach', () => {
    const battle = catalogBattle(ATLAS_C3, 15, ATLAS, [], { friend: TAGGER });
    expect(friendFires(battle)).toHaveLength(1);
  });

  it('sends the homing round after the mark in a session', () => {
    const battle = catalogBattle(ATLAS_C3, 10, ATLAS, [], { friend: TAGGER });
    const { events } = runSessionAttacks(
      battle.session.getSession(),
      new BotPlayer(new SeededRandom(1)),
      weaponsOf(battle),
      new Map(),
      grid,
    );
    expect(
      of<IHexAttackDeclaredPayload>(events, GameEventType.HexAttackDeclared),
    ).toEqual([
      expect.objectContaining({
        attackerId: 'attacker',
        hex: state(battle).units.target.position,
        weaponAttacks: [expect.objectContaining({ homing: true })],
      }),
    ]);
  });

  it('does the same in the simulator, where the round follows the mark', () => {
    const battle = catalogBattle(ATLAS_C3, 10, ATLAS, [], { friend: TAGGER });
    const events: IGameEvent[] = [...battle.session.getSession().events];
    runAttackPhase({
      state: state(battle),
      botPlayer: new BotPlayer(new SeededRandom(1)),
      grid,
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: 'test',
      random: new SeededRandom(1),
      weaponsByUnit: weaponsOf(battle),
    });
    const marks = of<IAttackDeclaredPayload>(
      events,
      GameEventType.AttackDeclared,
    ).filter(
      ({ attackerId, weapons }) =>
        attackerId === 'friend' && tagIds(battle).includes(weapons[0]),
    );
    expect(marks).toHaveLength(1);
    const [round] = of<IHexAttackResolvedPayload>(
      events,
      GameEventType.HexAttackResolved,
    );
    const marked = events.some(
      ({ type }) => type === GameEventType.DesignatorMarkerApplied,
    );
    expect(round.homing).toEqual(marked ? { targetId: 'target' } : {});
  });

  it.each([
    ['its own side', GameSide.Player, true],
    ['another side', GameSide.Opponent, undefined],
  ])('sends a homing round far out for a mark of %s', (_, side, homing) => {
    const battle = catalogBattle(ATLAS_C3, 20);
    const session = battle.session.getSession();
    const { units } = session.currentState;
    const marked = {
      ...units,
      target: { ...units.target, tagDesignated: true, taggedBy: [side] },
    };
    const given = chooseArtilleryOrder({
      log: {
        ...session,
        currentState: { ...session.currentState, units: marked },
      },
      grid,
      unitId: 'attacker',
      weapons: battle.attacker.weapons,
      known: marked,
    });
    expect(given?.homing).toBe(homing);
  });

  it('fires standard rounds where nobody can mark', () => {
    const battle = catalogBattle(ATLAS_C3, 10);
    const { events } = runSessionAttacks(
      battle.session.getSession(),
      new BotPlayer(new SeededRandom(1)),
      weaponsOf(battle),
      new Map(),
      grid,
    );
    const [order] = of<IHexAttackDeclaredPayload>(
      events,
      GameEventType.HexAttackDeclared,
    );
    expect(order.weaponAttacks[0]).not.toHaveProperty('homing');
  });
});
