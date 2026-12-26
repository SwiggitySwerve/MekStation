/**
 * Display labels for campaign pilot status and repair-ticket kind and
 * status. One owner for these tables so roster, solo desk and post-battle
 * views cannot drift. Pure data and lookups; badge styles stay with each
 * view.
 */
import type {
  RepairTicketKind,
  RepairTicketStatus,
} from '@/types/campaign/RepairTicket';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

export {
  REPAIR_KIND_LABEL,
  repairKindDisplayLabel,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/lib/campaign/repair/repairLabels';

export const PILOT_STATUS_LABEL: Readonly<Record<CampaignPilotStatus, string>> =
  {
    [CampaignPilotStatus.Active]: 'Active',
    [CampaignPilotStatus.Wounded]: 'Wounded',
    [CampaignPilotStatus.Critical]: 'Critical',
    [CampaignPilotStatus.OnLeave]: 'On Leave',
    [CampaignPilotStatus.MIA]: 'MIA',
    [CampaignPilotStatus.KIA]: 'KIA',
    [CampaignPilotStatus.Retired]: 'Retired',
    [CampaignPilotStatus.Deserted]: 'Deserted',
  };

/**
 * Compact kind badges in the post-battle repair preview. Deliberately
 * different copy from `REPAIR_KIND_LABEL` ("Ammo", "Heat recovery").
 */
const REPAIR_KIND_SHORT_LABEL: Readonly<Record<RepairTicketKind, string>> = {
  armor: 'Armor',
  structure: 'Structure',
  component: 'Component',
  ammo: 'Ammo',
  'heat-recovery': 'Heat recovery',
};

const REPAIR_STATUS_LABEL: Readonly<Record<RepairTicketStatus, string>> = {
  queued: 'Queued',
  'in-progress': 'In Progress',
  'parts-needed': 'Parts Needed',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Unknown saved values fall back to the raw value. */
export function pilotStatusDisplayLabel(status: CampaignPilotStatus): string {
  return PILOT_STATUS_LABEL[status] ?? status;
}

/** Unknown kinds keep the preview's capitalised raw value. */
export function repairKindShortLabel(kind: RepairTicketKind): string {
  return (
    REPAIR_KIND_SHORT_LABEL[kind] ??
    kind.charAt(0).toUpperCase() + kind.slice(1)
  );
}

/** Unknown saved values fall back to the raw value. */
export function repairStatusDisplayLabel(status: RepairTicketStatus): string {
  return REPAIR_STATUS_LABEL[status] ?? status;
}
