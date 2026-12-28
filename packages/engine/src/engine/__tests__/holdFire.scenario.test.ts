/** A computer unit on its way out leaves alone who leaves it alone. */
import { GameEventType, GamePhase } from '@/types/gameplay';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { CLIFFS, leave, ordersOf, play } from './retreat.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
function toPhase({ session }: ICatalogBattle, phase: GamePhase): void {
  do session.advancePhase();
  while (session.getSession().currentState.phase !== phase);
}

describe('a computer unit that withdraws', () => {
  it('does not shoot, and stops the turn there', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    leave(battle, 'attacker');
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).toEqual([]);
  });

  it('shoots back from the turn after it was shot at', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS);
    leave(battle, 'attacker');
    play(battle);
    // It was only just crippled then, so that turn's shots do not count yet.
    battle.nextWeaponPhase();
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).toEqual([]);
    battle.nextWeaponPhase();
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).not.toEqual([]);
  });

  it('shoots where no way leads to its edge', () => {
    const battle = catalogBattle(ATLAS, 3, ATLAS, [], { hills: CLIFFS });
    leave(battle, 'attacker');
    play(battle);
    expect(ordersOf(battle, GameEventType.AttackDeclared)).not.toEqual([]);
  });

  it.each([
    ['holds its blows', true],
    ['strikes while it does not withdraw', false],
  ])('%s', (_name, leaves) => {
    const battle = catalogBattle(ATLAS, 1, ATLAS);
    if (leaves) leave(battle, 'attacker');
    toPhase(battle, GamePhase.PhysicalAttack);
    play(battle);
    expect(
      ordersOf(battle, GameEventType.PhysicalAttackDeclared).length > 0,
    ).toBe(!leaves);
  });
});
