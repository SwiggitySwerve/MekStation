/** The computer spares a crippled enemy whose side fights with honor. */
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { AI_FINISHES_CRIPPLED } from '@/utils/gameplay/aiFinishesCrippledId';
import {
  createPilotHitEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import { entryAt } from '@/utils/indexed';

import { sparedBy } from '../aiHonor';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';
import { CLIFFS, leave, ordersOf, play } from './retreat.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The pilot is hurt enough for the unit to count as crippled. */
function cripple({ session }: ICatalogBattle, unitId = 'target'): void {
  recordEvent(session, ({ id, currentState }, sequence) =>
    createPilotHitEvent(
      id,
      sequence,
      currentState.turn,
      currentState.phase,
      unitId,
      4,
      4,
      'head_hit',
      false,
    ),
  );
}

const spares = ({ session }: ICatalogBattle) =>
  sparedBy(session.getSession(), GameSide.Player).has('target');

describe('a crippled enemy', () => {
  it('is not shot at', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    cripple(battle);
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).toEqual([]);
  });

  it('is shot at where the battle says the computer finishes them', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [AI_FINISHES_CRIPPLED]);
    cripple(battle);
    expect(spares(battle)).toBe(false);
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).not.toEqual([]);
  });

  it('is kicked all the same, as in MegaMek', () => {
    const battle = catalogBattle(ATLAS, 1, ATLAS);
    cripple(battle);
    const { session } = battle;
    do session.advancePhase();
    while (
      session.getSession().currentState.phase !== GamePhase.PhysicalAttack
    );
    play(battle);
    expect(ordersOf(battle, GameEventType.PhysicalAttackDeclared)).not.toEqual(
      [],
    );
  });

  it('is shot at from the turn after it fired', () => {
    // With no way out it fires although it withdraws.
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], { hills: CLIFFS });
    const { turn } = battle.session.getSession().currentState;
    cripple(battle);
    battle.session.runAITurn(GameSide.Player);
    battle.session.runAITurn(GameSide.Opponent);
    expect(
      battle.session
        .getSession()
        .events.some(
          ({ actorId, type }) =>
            type === GameEventType.AttackDeclared && actorId === 'target',
        ),
    ).toBe(true);
    expect(spares(battle)).toBe(true);
    battle.nextWeaponPhase();
    expect(
      entryAt(battle.session.getSession().currentState.units, 'target')
        .crippledInTurn,
    ).toBe(turn);
    expect(spares(battle)).toBe(false);
  });

  it.each([
    ['is spared while its side lets the leaving go', false],
    ['is not spared once its side fired at a unit on its way out', true],
  ])('%s', (_name, shot) => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    leave(battle, 'attacker');
    // Ordered this turn, it is on its way out from the next.
    battle.nextWeaponPhase();
    battle.session.runAITurn(GameSide.Player);
    if (shot) battle.session.runAITurn(GameSide.Opponent);
    battle.nextWeaponPhase();
    // Crippled only now, so its own shot does not count against it.
    cripple(battle);
    expect(spares(battle)).toBe(!shot);
  });
});

// The simulator names nobody, or the killer, as the actor of a destruction.
it.each([
  ['costs its side no honor when it is shot dead', 'target', undefined, true],
  ['costs it when it kicks somebody dead', 'friend', 'target', false],
])(
  'a crippled unit that fired %s in that turn',
  (_name, destroyed, actorId, spared) => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
      friend: ATLAS,
      foe: ATLAS,
      hills: CLIFFS,
    });
    cripple(battle);
    battle.nextWeaponPhase();
    battle.session.applyAttack('target', 'attacker', [
      battle.target.weapons[0].id,
    ]);
    recordEvent(battle.session, ({ id, currentState }, sequence) => ({
      ...createUnitDestroyedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: destroyed,
        cause: 'damage',
      }),
      actorId,
    }));
    battle.nextWeaponPhase();
    cripple(battle, 'foe');
    expect(
      sparedBy(battle.session.getSession(), GameSide.Player).has('foe'),
    ).toBe(spared);
  },
);

it('shoots at an enemy that leaves without being crippled', () => {
  const battle = catalogBattle(ATLAS, 3, ATLAS);
  leave(battle, 'target');
  expect(spares(battle)).toBe(false);
});
