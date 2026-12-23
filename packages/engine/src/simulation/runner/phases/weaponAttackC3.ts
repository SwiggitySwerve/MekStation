import { IGameState, IToHitModifier } from '@/types/gameplay';
import { iNarcHomingModifier } from '@/utils/gameplay/designatorMarkers';

import type { IWeapon } from '../../ai/types';

import { hasINarcPodType } from './weaponAttackDesignatorMarkers';

export { hasPlaytest3C3SpotterLineOfSightRule } from '@/utils/gameplay/c3Network/spotterRule';

export { isFlightPathAffectedByINarcECM } from '@/utils/gameplay/missileGuidance';

export function iNarcHomingToHitModifier(options: {
  attackerTeamId?: string;
  targetINarcedBy: readonly string[];
  targetEcmProtected?: boolean;
  weapon: IWeapon;
  ammoState?: IGameState['units'][string]['ammoState'];
}): IToHitModifier | null {
  return iNarcHomingModifier({
    attackerTeamId: options.attackerTeamId,
    homingTeams: options.targetINarcedBy,
    targetEcmProtected: options.targetEcmProtected,
    weapon: options.weapon,
    ammoState: options.ammoState,
  });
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
