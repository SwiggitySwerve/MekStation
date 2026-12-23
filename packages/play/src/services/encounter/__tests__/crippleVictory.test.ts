/**
 * An encounter set to "Cripple enemy force" ends when that share of a force is
 * crippled, in every way a battle can be fought.
 */
import type { IEncounter, IVictoryCondition } from '@/types/encounter';

import { pilot, readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { calculateGameOutcome } from '@/services/game-resolution/GameOutcomeCalculator';
import { VictoryConditionType } from '@/types/encounter';
import { GameSide, type IGameSession } from '@/types/gameplay';
import { isUnitCrippled } from '@/utils/gameplay/crippledUnit';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  battleEndLabel,
  derivePostBattleReport,
} from '@/utils/gameplay/postBattleReport';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

const CRIPPLE: IVictoryCondition = {
  type: VictoryConditionType.Cripple,
  threshold: 50,
};
const LANCE = [
  'battlemechs/2-star-league/standard/Atlas AS7-D',
  'battlemechs/2-star-league/standard/Atlas AS7-D',
];

function configFor(...victoryConditions: IVictoryCondition[]) {
  return buildGameConfigFromEncounter({
    id: 'encounter-1',
    mapConfig: { radius: 6 },
    victoryConditions,
    optionalRules: [],
  } as unknown as IEncounter);
}

function fight(
  { turnLimit, victoryConditions }: ReturnType<typeof configFor>,
  live: boolean,
): IGameSession {
  const force = (side: GameSide) =>
    LANCE.map((file, index) => ({
      ...adaptUnitFromData(readCatalogUnit(file), { side })!,
      id: `${side}-${index}`,
    }));
  const player = force(GameSide.Player);
  const opponent = force(GameSide.Opponent);
  return new GameEngine({
    seed: 7,
    mapRadius: 6,
    turnLimit: turnLimit || 60,
    victoryConditions,
    ...(live ? { sequencedTurns: true } : {}),
  }).runToCompletion(player, opponent, [
    ...player.map(({ id }) => pilot(id, GameSide.Player)),
    ...opponent.map(({ id }) => pilot(id, GameSide.Opponent)),
  ]);
}

const outCount = (session: IGameSession, side: GameSide) =>
  Object.values(session.currentState.units).filter(
    (u) =>
      u.side === side && (!getUnitOperability(u).onField || isUnitCrippled(u)),
  ).length;

describe('an encounter with the Cripple victory condition', () => {
  it.each([
    ['live turns', true],
    ['the older auto-resolve', false],
  ])('ends the battle once half a force is crippled: %s', (_name, live) => {
    const session = fight(configFor(CRIPPLE), live);
    const { result, turn } = session.currentState;
    expect(result?.reason).toBe('objective');
    const loser =
      result?.winner === GameSide.Player ? GameSide.Opponent : GameSide.Player;
    expect(outCount(session, loser)).toBeGreaterThanOrEqual(1);

    const toTheEnd = fight(
      configFor({ type: VictoryConditionType.DestroyAll }),
      live,
    );
    expect(toTheEnd.currentState.result?.reason).toBe('destruction');
    expect(turn).toBeLessThan(toTheEnd.currentState.turn);
  });

  it('says what ended the battle', () => {
    const session = fight(configFor(CRIPPLE), true);
    const { description } = calculateGameOutcome({
      state: session.currentState,
      events: session.events,
      config: session.config,
      startedAt: session.createdAt,
      endedAt: session.updatedAt,
    });
    expect(description).toMatch(/50% of (the enemy|your) force/);
    expect(battleEndLabel(derivePostBattleReport(session))).toBe(
      'Enemy Force Crippled',
    );
  });

  it('keeps the result of a battle recorded before the condition worked', () => {
    const old = fight(
      { ...configFor(CRIPPLE), victoryConditions: ['cripple:50'] },
      true,
    );
    expect(old.currentState.result?.reason).toBe('destruction');
    expect(deriveState(old.id, old.events).crippleVictory).toBeUndefined();
  });
});
