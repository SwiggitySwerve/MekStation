/**
 * The piloting roll of a 'Mech that moved and fires a heavy or improved heavy
 * Gauss rifle, hit or miss (MegaMek 48fcb2f64a1b HGRHandler.java:76-99,
 * ISHGaussRifle.java:127, ISImpHGaussRifle.java:105). A unit that is prone or
 * stood still makes none (TWRulesWeapons.java:195-200).
 */
import type {
  IGameSession,
  IPendingPSR,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GamePhase, MovementType } from '@/types/gameplay';
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';
import { entryAt } from '@/utils/indexed';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import { skillsInBattle } from './crewSeats';
import { createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';

/**
 * The roll's modifier by weight class: +2 up to 35 tons, +1 up to 55, 0 up to
 * 75 and -1 up to 100 (HGRHandler.java:88-98). Heavier units make no roll.
 */
function recoilModifier(tonnage: number): number | undefined {
  if (tonnage <= 35) return 2;
  if (tonnage <= 55) return 1;
  if (tonnage <= 75) return 0;
  return tonnage <= 100 ? -1 : undefined;
}

/** The roll `unit` owes for firing this weapon, if any. */
export function heavyGaussRecoilPsr(
  unit: IUnitGameState,
  weaponName: string,
): IPendingPSR | null {
  if (!/^(improved )?heavy gauss rifle$/i.test(weaponName)) return null;
  if (!isBattleMechLikeUnitType(unit.unitType) || unit.prone) return null;
  if (unit.movementThisTurn === MovementType.Stationary) return null;
  const modifier =
    unit.tonnage === undefined ? undefined : recoilModifier(unit.tonnage);
  if (modifier === undefined) return null;
  return {
    entityId: unit.id,
    reason: 'Fired a heavy Gauss rifle after moving',
    reasonCode: PSRTrigger.HeavyGaussRecoil,
    additionalModifier: modifier,
    triggerSource: PSRTrigger.HeavyGaussRecoil,
  };
}

/** Records the piloting roll a heavy Gauss rifle's recoil asks of its firer. */
export function queueHeavyGaussRecoil<
  Log extends ICombatLog & Partial<Pick<IGameSession, 'units'>>,
>(session: Log, attackerId: string, weaponName: string): Log {
  const attacker = entryAt(session.currentState.units, attackerId);
  const psr = heavyGaussRecoilPsr(attacker, weaponName);
  if (!psr) return session;
  return appendEvent(
    session,
    createPSRTriggeredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: GamePhase.WeaponAttack,
      unitId: attackerId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.reasonCode ?? psr.triggerSource,
      basePilotingSkill: skillsInBattle(session, attackerId).piloting,
      reasonCode: psr.reasonCode,
    }),
  );
}
