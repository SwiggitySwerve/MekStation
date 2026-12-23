import type { IUnitGameState } from '@/types/gameplay';

import { hasSPA } from '../spaModifiers/canonicalize';
import { isMekCoverUnitType } from '../terrainCover';

/**
 * Human TRO: +1 on the number-of-criticals roll of a shot at the chosen kind
 * of unit (TWDamageManager.java:2931-2943). Only weapon hits name their
 * attacker (WeaponHandler.java:2039), so physical attacks and falls get none.
 * Aircraft criticals never read the bonus (TWGameManager.checkAeroCrits), and
 * battle armor rolls none.
 */
export function humanTroCriticalModifier(
  attacker:
    | Pick<IUnitGameState, 'abilities' | 'designatedUnitType'>
    | undefined,
  target: Pick<IUnitGameState, 'combatState' | 'unitType'>,
): number {
  if (!hasSPA(attacker?.abilities ?? [], 'human_tro')) return 0;
  const vehicle = target.combatState?.kind === 'vehicle';
  const mek = !target.combatState && isMekCoverUnitType(target.unitType);
  return (vehicle && attacker?.designatedUnitType === 'vehicle') ||
    (mek && attacker?.designatedUnitType === 'mek')
    ? 1
    : 0;
}
