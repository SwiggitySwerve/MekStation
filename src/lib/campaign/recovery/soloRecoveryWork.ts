/** Internal result of one optional, fully quoted order.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';
import type { IPilotSkills } from '@/types/pilot';

export interface ISoloRecoveryWork extends Omit<
  ISoloRecoveryQuote,
  'id' | 'endsOn' | 'balanceAfter' | 'readiness'
> {
  readonly workshop?: Pick<
    SerializedCampaignBody,
    'repairQueue' | 'unitCombatStates' | 'partsInventory'
  >;
  readonly pilot?: SerializedCampaignRosterEntry;
  readonly skills?: IPilotSkills;
}
