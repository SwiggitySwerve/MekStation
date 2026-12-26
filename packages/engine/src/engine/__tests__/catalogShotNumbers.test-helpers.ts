/** The to-hit number of one laser shot, from every place that works it out. */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IGameEvent,
  IWeaponStatus,
} from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType } from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { ICatalogBattle } from './catalogBattle';

import { toAIUnitState } from '../GameEngine.helpers';

const stateOf = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

export const laserOf = (battle: ICatalogBattle) =>
  battle.attacker.weapons.find(({ id }) => id.includes('medium-laser'))!;

/** The composer's number for the same laser, before it is declared. */
export function forecast(battle: ICatalogBattle): number | undefined {
  const weapon = laserOf(battle);
  const { forecasts } = projectComposerAssignments(
    {
      attackerId: 'attacker',
      focusedTargetId: 'target',
      composedTwist: null,
      assignments: [{ weaponId: weapon.id, targetId: 'target' }],
    } as unknown as IAttackIntentState,
    {
      active: true,
      attackerId: 'attacker',
      unit: stateOf(battle).units.attacker,
      weapons: [
        {
          ...weapon,
          ranges: {
            short: weapon.shortRange,
            medium: weapon.mediumRange,
            long: weapon.longRange,
          },
        } as unknown as IWeaponStatus,
      ],
      session: battle.session.getSession(),
      grid: battle.session.getGrid(),
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
  return forecasts.get(weapon.id)?.finalToHit;
}

/** The number the computer player plans with. */
export function estimate(battle: ICatalogBattle): number {
  const live = battle.session.getSession();
  const grid = createRecoveredGridFromSession(live)!;
  const [shooter, target] = (['attacker', 'target'] as const).map((id) =>
    toAIUnitState(
      live.currentState.units[id],
      (id === 'attacker' ? battle.attacker : battle.target).weapons,
      4,
    ),
  );
  const seeing = withAttackSight(shooter, [target], grid, {
    currentState: live.currentState,
    events: live.events,
    optionalRules: live.config.optionalRules,
  });
  return estimateAIAttackToHit(seeing, target, {
    weapon: laserOf(battle),
    grid,
  }).finalToHit;
}

/** The number the simulator declares for the same shot. */
export function simulated(battle: ICatalogBattle): number {
  const { session, attacker } = battle;
  const live = session.getSession();
  const events: IGameEvent[] = [];
  const bot = new BotPlayer(new SeededRandom(1));
  bot.playAttackPhase = () => ({
    type: GameEventType.AttackDeclared,
    payload: {
      attackerId: 'attacker',
      targetId: 'target',
      weapons: [laserOf(battle).id],
    },
  });
  runWeaponAttackForUnit({
    unitId: 'attacker',
    events,
    gameId: live.id,
    optionalRules: live.config.optionalRules,
    grid: createRecoveredGridFromSession(live),
    currentState: live.currentState,
    botPlayer: bot,
    allAIUnits: [
      toAIUnitState(live.currentState.units.attacker, attacker.weapons, 4),
    ],
    d6Roller: () => 3,
    weaponsByUnit: new Map([['attacker', attacker.weapons]]),
    getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
  });
  return (
    events.find(({ type }) => type === GameEventType.AttackDeclared)!
      .payload as IAttackDeclaredPayload
  ).toHitNumber;
}
