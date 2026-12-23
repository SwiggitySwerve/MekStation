/** A Streak that finds no lock fires nothing, yet its arm has fired this turn
 * and may not punch: StreakHandler.java:181-185, MegaMek 48fcb2f64a1b. */
import type { IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

/** One Streak SRM 2 in each arm. */
const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-6S';

/** What a left punch would need to hit after the Archer has fired. */
function simulatedPunch(fires: boolean): number | null | undefined {
  const { session, attacker } = catalogBattle(ARCHER, 1);
  const live = session.getSession();
  const { units } = live.currentState;
  const grid = createRecoveredGridFromSession(live);
  const events: IGameEvent[] = [];
  const common = { unitId: 'attacker', events, gameId: live.id, grid };
  const streaks = attacker.weapons.filter(({ id }) => id.includes('streak'));
  expect(streaks).toHaveLength(2);
  const shooter = new BotPlayer(new SeededRandom(1));
  shooter.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: streaks.map(({ id }) => id),
    },
  });
  const weaponsByUnit = new Map([['attacker', attacker.weapons]]);
  const fired = fires
    ? runWeaponAttackForUnit({
        ...common,
        currentState: live.currentState,
        botPlayer: shooter,
        allAIUnits: [toAIUnitState(units.attacker, attacker.weapons, 4)],
        d6Roller: () => 1,
        weaponsByUnit,
        getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
      })
    : live.currentState;
  const shots = events.filter(
    ({ type }) => type === GameEventType.AttackResolved,
  );
  expect(shots.map(({ payload }) => payload)).toEqual(
    fires
      ? [
          expect.objectContaining({ hit: false, heat: 0 }),
          expect.objectContaining({ hit: false, heat: 0 }),
        ]
      : [],
  );

  let number: number | null | undefined;
  const puncher = new BotPlayer(new SeededRandom(1));
  puncher.playPhysicalAttackPhase = (_attacker, _targets, options) => {
    number = options?.toHitFor?.('target', {
      attackType: 'punch',
      limb: 'leftArm',
    });
    return null;
  };
  runPhysicalAttackForUnit({
    ...common,
    currentState: { ...fired, phase: GamePhase.PhysicalAttack },
    botPlayer: puncher,
    random: new SeededRandom(1),
    d6Roller: () => 6,
  });
  return number;
}

it('an arm whose Streak found no lock cannot punch in the simulator', () => {
  expect(simulatedPunch(false)).toEqual(expect.any(Number));
  expect(simulatedPunch(true)).toBeNull();
});
