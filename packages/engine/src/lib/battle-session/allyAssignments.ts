import type { IBattleAlly } from '@/types/campaign/ContractBattle';
import type { IAssignment } from '@/types/force';

import { ForcePosition } from '@/types/force';

/** The employer's units as slots behind the `taken` slots of a force. */
export const allyAssignments = (
  allies: readonly IBattleAlly[],
  taken: number,
): (IAssignment & { readonly unitId: string })[] =>
  allies.map(({ unitRef }, index) => ({
    id: `ally-${index + 1}`,
    pilotId: null,
    unitId: unitRef,
    position: ForcePosition.Member,
    slot: taken + index + 1,
  }));
