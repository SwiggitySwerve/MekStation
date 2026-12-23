import { IGameState, IToHitModifier } from '@/types/gameplay';
import { isNarcCompatibleMissileWeapon } from '@/utils/gameplay/specialWeaponMechanics';
import { weaponTypeText } from '@/utils/gameplay/weaponTypeText';

import type { IWeapon } from '../../ai/types';

import { hasINarcPodType } from './weaponAttackDesignatorMarkers';

export { hasPlaytest3C3SpotterLineOfSightRule } from '@/utils/gameplay/c3Network/spotterRule';

export {
  isAttackerStealthArmorActive,
  isFlightPathAffectedByINarcECM,
} from '@/utils/gameplay/missileGuidance';

export function iNarcHomingToHitModifier(options: {
  attackerTeamId?: string;
  targetINarcedBy: readonly string[];
  targetEcmProtected?: boolean;
  weapon: IWeapon;
}): IToHitModifier | null {
  const { attackerTeamId, targetEcmProtected, targetINarcedBy, weapon } =
    options;
  if (attackerTeamId === undefined) return null;
  if (targetEcmProtected === true) return null;
  if (!targetINarcedBy.includes(attackerTeamId)) return null;
  if (!isNarcCompatibleMissileWeapon(weaponTypeText(weapon.id, weapon.name))) {
    return null;
  }

  return {
    name: 'iNARC Homing',
    value: -1,
    source: 'equipment',
  };
}

export function iNarcHaywireToHitModifier(
  attacker: IGameState['units'][string] | undefined,
): IToHitModifier | null {
  if (!hasINarcPodType(attacker, 'haywire')) return null;

  return {
    name: 'iNARC Haywire',
    value: 1,
    source: 'equipment',
  };
}

// Preserve the runner API while all live callers use the same C3 network.
export {
  canUnitParticipateInC3,
  pruneInactiveC3Networks,
  hydrateC3NetworkStateFromGameState as hydrateC3StateForAttack,
} from '@/utils/gameplay/c3Network/stateHydration';
export {
  normalizeC3CriticalText,
  criticalLocationFromC3SourceLocation,
  criticalSlotTextMatchesC3Role,
  isC3EquipmentDestroyedByCriticalManifest,
  hasUsableC3EquipmentForRole,
} from '@/utils/gameplay/c3Network/equipment';
