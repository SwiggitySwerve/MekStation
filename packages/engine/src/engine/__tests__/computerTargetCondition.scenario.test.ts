/**
 * The computer sees how badly each enemy is hurt, measured against the armor
 * the enemy entered the battle with.
 */
import type { IAIUnitState } from '@/simulation/ai/types';
import type { IGameSession } from '@/types/gameplay';

import { scoreTarget } from '@/simulation/ai/AttackAI';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase as runRunnerAttackPhase } from '@/simulation/runner/phases/weaponAttack';
import { GameSide } from '@/types/gameplay';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { visibleOpponents } from '../aiMovementPlanning';
import { runAttackPhase } from '../GameEngine.phases';
import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The target with its right torso open and half that structure gone. */
function hurtTarget(session: IGameSession): IGameSession {
  const { armor, structure } = session.currentState.units.target;
  const structureRemaining = Math.floor(structure.right_torso / 2);
  return appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      unitId: 'target',
      location: 'right_torso',
      damage: armor.right_torso + structure.right_torso - structureRemaining,
      armorRemaining: 0,
      structureRemaining,
      locationDestroyed: false,
    }),
  );
}

/** Who the computer was shown as a target of `attacker`. */
function shownTarget(play: (gunner: BotPlayer) => void): IAIUnitState {
  let shown: IAIUnitState | undefined;
  const gunner = new BotPlayer(new SeededRandom(1));
  gunner.playAttackPhase = ({ unitId }, enemies) => {
    if (unitId === 'attacker')
      shown = enemies.find((enemy) => enemy.unitId === 'target');
    return null;
  };
  play(gunner);
  if (!shown) throw new Error('The target was not shown');
  return shown;
}

function battle() {
  const { session, attacker, target } = catalogBattle(ATLAS, 3, ATLAS);
  const whole = session.getSession();
  const weapons = new Map([
    ['attacker', attacker.weapons],
    ['target', target.weapons],
  ]);
  const grid = createRecoveredGridFromSession(whole);
  return {
    whole,
    hurt: hurtTarget(whole),
    paths: {
      'a battle the computer plays through': (live: IGameSession) =>
        shownTarget((gunner) =>
          runAttackPhase(live, gunner, weapons, new Map(), grid),
        ),
      "a player's battle": (live: IGameSession) =>
        visibleOpponents(live, grid, GameSide.Player, weapons, new Map())[0],
      'a simulated battle': (live: IGameSession) =>
        shownTarget((gunner) =>
          runRunnerAttackPhase({
            state: live.currentState,
            botPlayer: gunner,
            grid,
            invariantRunner: new InvariantRunner(),
            violations: [],
            events: [...live.events],
            gameId: live.id,
            random: new SeededRandom(1),
            weaponsByUnit: weapons,
          }),
        ),
    },
  };
}

it.each([
  'a battle the computer plays through',
  "a player's battle",
  'a simulated battle',
] as const)('%s shows the computer the hurt of its target', (path) => {
  const { whole, hurt, paths } = battle();
  const fresh = paths[path](whole);
  const shown = paths[path](hurt);

  expect(fresh.remainingHpFraction).toBe(1);
  expect(shown.remainingHpFraction).toBeGreaterThan(0.8);
  expect(shown.remainingHpFraction).toBeLessThan(1);
  expect(shown.structureState?.armorMaxByLocation.right_torso).toBe(
    whole.currentState.units.target.armor.right_torso,
  );
  expect(shown.structureState?.armorByLocation.right_torso).toBe(0);
  // The rear of a torso shares its structure and is not counted again.
  expect(shown.structureState?.internalByLocation).not.toHaveProperty(
    'right_torso_rear',
  );
  expect(shown.structureState?.internalMaxByLocation.right_torso).toBe(
    whole.currentState.units.target.structure.right_torso,
  );

  // A veteran goes for the open torso; a weaker enemy is a smaller threat.
  const veteran = { critSeekingWeight: 8 } as Parameters<typeof scoreTarget>[2];
  const attacker = { ...fresh, unitId: 'attacker', side: GameSide.Player };
  expect(scoreTarget(attacker, shown)).toBeLessThan(
    scoreTarget(attacker, fresh),
  );
  expect(
    scoreTarget(attacker, shown, veteran) - scoreTarget(attacker, shown),
  ).toBeGreaterThan(0);
});
