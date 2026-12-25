/** A computer unit on its way out leaves alone who leaves it alone. */
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { createRetreatTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A ring round the battle that nobody climbs. */
const CLIFFS = hexesInRange({ q: 0, r: 0 }, 15)
  .filter((hex) => hexDistance({ q: 0, r: 0 }, hex) === 15)
  .map((hex) => ({ ...hex, level: 9 }));

/** The attacker has begun to withdraw to the north edge. */
function withdraw(battle: ICatalogBattle): void {
  recordEvent(battle.session, ({ id, currentState }, sequence) =>
    createRetreatTriggeredEvent(
      id,
      sequence,
      currentState.turn,
      currentState.phase,
      'attacker',
      'north',
      'crippled',
    ),
  );
}

const orders = (battle: ICatalogBattle, type: GameEventType) =>
  battle.session
    .getSession()
    .events.filter(
      (event) => event.type === type && event.actorId === 'attacker',
    );

function toPhase({ session }: ICatalogBattle, phase: GamePhase): void {
  do session.advancePhase();
  while (session.getSession().currentState.phase !== phase);
}

/** Both sides' orders for the phase; the unit's turn may come second. */
function play({ session }: ICatalogBattle): void {
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.runAITurn(GameSide.Player);
}

describe('a computer unit that withdraws', () => {
  it('does not shoot, and stops the turn there', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    withdraw(battle);
    play(battle);
    expect(orders(battle, GameEventType.AttackDeclared)).toEqual([]);
  });

  it('shoots back from the turn after it was shot at', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    withdraw(battle);
    play(battle);
    // It was only just crippled then, so that turn's shots do not count yet.
    battle.nextWeaponPhase();
    play(battle);
    expect(orders(battle, GameEventType.AttackDeclared)).toEqual([]);
    battle.nextWeaponPhase();
    play(battle);
    expect(orders(battle, GameEventType.AttackDeclared)).not.toEqual([]);
  });

  it('shoots where no way leads to its edge', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], { hills: CLIFFS });
    withdraw(battle);
    play(battle);
    expect(orders(battle, GameEventType.AttackDeclared)).not.toEqual([]);
  });

  it.each([
    ['holds its blows', true],
    ['strikes while it does not withdraw', false],
  ])('%s', (_name, leaves) => {
    const battle = catalogBattle(ATLAS, 1, ATLAS);
    if (leaves) withdraw(battle);
    toPhase(battle, GamePhase.PhysicalAttack);
    play(battle);
    expect(
      orders(battle, GameEventType.PhysicalAttackDeclared).length > 0,
    ).toBe(!leaves);
  });
});
