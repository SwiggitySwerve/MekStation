/**
 * The optional result at the turn limit: the side that dealt more damage wins
 * (`turnLimitOutcome.ts`). Without the option the battle is a draw.
 */
import { calculateGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import { GameSide } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';
import {
  resolveTurnLimitWinner,
  TURN_LIMIT_BY_DAMAGE,
} from '@/utils/gameplay/turnLimitOutcome';

import { catalogBattle, pilot, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CARRIER = 'vehicles/AC-2 Carrier (LB-X)';
const FIGHTER = "aerospace/'Astrolux' Staryacht LC-100";

/** Play the battle to its end, firing the attacker's lasers once if asked. */
function playOut(
  target: string,
  optionalRules: readonly string[],
  shoot: boolean,
): ICatalogBattle {
  // An aircraft passes at altitude 4, eight hexes farther.
  const battle = catalogBattle(ATLAS, 1, target, optionalRules, {
    turnLimit: 3,
  });
  if (shoot) {
    const lasers = battle.attacker.weapons
      .filter((weapon) => /medium-laser/.test(weapon.id))
      .map((weapon) => weapon.id);
    battle.fire(lasers, Array<number>(12).fill(5));
  }
  for (let step = 0; !battle.session.getSession().currentState.result; step++) {
    if (step > 30) throw new Error('The battle never reached its turn limit');
    battle.session.advancePhase();
  }
  return battle;
}

describe('a battle that reaches its turn limit', () => {
  it.each([
    ["a 'Mech", ATLAS],
    ['a vehicle', CARRIER],
    ['an aircraft', FIGHTER],
  ])('goes to the side that damaged %s, when so chosen', (_, target) => {
    const { session } = playOut(target, [TURN_LIMIT_BY_DAMAGE], true);
    const { id, events, currentState } = session.getSession();

    expect(currentState.result).toMatchObject({
      winner: GameSide.Player,
      reason: 'turn_limit',
    });
    // The log alone, as recovery reads it, gives the same answer.
    const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
    expect(resolveTurnLimitWinner(folded)).toBe(GameSide.Player);
  });

  it('is a draw without the option, whoever dealt damage', () => {
    const { session } = playOut(ATLAS, [], true);

    expect(session.getSession().currentState.result).toMatchObject({
      winner: 'draw',
      reason: 'turn_limit',
    });
  });

  it('is a draw at equal damage', () => {
    const { session } = playOut(ATLAS, [TURN_LIMIT_BY_DAMAGE], false);

    expect(session.getSession().currentState.result?.winner).toBe('draw');
  });

  it('does not count damage a campaign unit deploys with', () => {
    const unit = (id: string, side: GameSide, armor: number) => ({
      ...pilot(id, side),
      armorByLocation: { head: 9 },
      structureByLocation: { head: 3 },
      campaignCondition: {
        pilotWounds: 0,
        heat: 0,
        armor: { head: armor },
        structure: { head: 3 },
        ammo: {},
      },
    });
    const session = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 3,
        victoryConditions: ['destroy_all'],
        optionalRules: [TURN_LIMIT_BY_DAMAGE],
        seed: 5,
        houseRules: {
          baseId: 'mekstation',
          baseVersion: 1,
          sourceRevision: 3,
          values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
        },
      },
      [unit('mine', GameSide.Player, 9), unit('theirs', GameSide.Opponent, 2)],
    );

    expect(session.currentState.units.theirs.armor.head).toBe(2);
    expect(resolveTurnLimitWinner(session.currentState)).toBe('draw');
  });

  it('says so in the goal and in the result', () => {
    const { session } = playOut(ATLAS, [TURN_LIMIT_BY_DAMAGE], true);
    const { currentState, events, config } = session.getSession();

    expect(battleGoal(currentState, 3).detail).toContain(
      'After turn 3 the side that dealt more damage wins',
    );
    expect(
      calculateGameOutcome({
        state: currentState,
        events,
        config,
        startedAt: '2026-01-01T00:00:00.000Z',
        endedAt: '2026-01-01T00:10:00.000Z',
      }).description,
    ).toBe('Victory! Turn limit reached and your side dealt more damage.');
  });
});
