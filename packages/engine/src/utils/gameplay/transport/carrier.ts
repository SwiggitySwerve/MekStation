/** Which units carry infantry, whoever it is (MegaMek 48fcb2f64). */
import type { IGameConfig, IUnitGameState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/** Campaigns do not know of passengers yet, so their battles have none. */
const CAMPAIGN_REASON =
  'Infantry cannot ride in vehicles in campaign battles yet';

/** Why nobody may ride in this unit in this battle. */
export function carriesNobody(
  { combatState, troopRooms }: IUnitGameState,
  config: Pick<IGameConfig, 'campaignId' | 'contractId'>,
): string | undefined {
  if (
    combatState?.kind !== 'vehicle' ||
    !troopRooms?.length ||
    combatState.state.motionType === GroundMotionType.VTOL ||
    combatState.state.motionType === GroundMotionType.WIGE
  )
    return 'This unit carries no infantry';
  return config.campaignId != null || config.contractId != null
    ? CAMPAIGN_REASON
    : undefined;
}
