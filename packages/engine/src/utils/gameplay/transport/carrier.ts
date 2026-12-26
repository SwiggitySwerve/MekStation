/** Which units carry infantry, whoever it is (MegaMek 48fcb2f64). */
import type { IUnitGameState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/** Why nobody may ride in this unit. */
export const carriesNobody = ({
  combatState,
  troopRooms,
}: IUnitGameState): string | undefined =>
  combatState?.kind !== 'vehicle' ||
  !troopRooms?.length ||
  combatState.state.motionType === GroundMotionType.VTOL ||
  combatState.state.motionType === GroundMotionType.WIGE
    ? 'This unit carries no infantry'
    : undefined;
