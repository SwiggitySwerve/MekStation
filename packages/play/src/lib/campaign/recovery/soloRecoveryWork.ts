/** Internal result of one optional, fully quoted order.
 */
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterEntry,
} from '@/types/campaign/SerializedCampaign';
import type { ISoloRecoveryQuote } from '@/types/campaign/SoloRecovery';
import type { IPilotSkills } from '@/types/pilot';

export interface ISoloRecoveryWork extends Omit<
  ISoloRecoveryQuote,
  'id' | 'endsOn' | 'upkeep' | 'balanceAfter' | 'readiness'
> {
  readonly workshop?: Pick<
    SerializedCampaignBody,
    'repairQueue' | 'unitCombatStates' | 'partsInventory'
  >;
  readonly pilot?: SerializedCampaignRosterEntry;
  readonly skills?: IPilotSkills;
}
