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
import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { getLocationDisplayName } from '@/utils/gameplay/hitLocation';
import {
  isTrooperLocation,
  trooperLocationName,
} from '@/utils/gameplay/infantry/smallUnitLocations';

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

export const REPAIR_KIND_LABEL: Readonly<Record<RepairTicketKind, string>> = {
  armor: 'Armor',
  structure: 'Structure',
  component: 'Component',
  ammo: 'Ammunition',
  'heat-recovery': 'Heat Recovery',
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

/** Unknown saved values fall back to the raw value. */
export function repairKindDisplayLabel(kind: RepairTicketKind): string {
  return REPAIR_KIND_LABEL[kind] ?? kind;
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

/** An aircraft's armored arcs and its one structure, as they are saved. */
const AIRCRAFT_LOCATION_LABEL: Readonly<Record<string, string>> = {
  nose: 'Nose',
  leftWing: 'Left Wing',
  rightWing: 'Right Wing',
  leftSide: 'Left Side',
  rightSide: 'Right Side',
  aft: 'Aft',
  si: 'Structural Integrity',
};

/**
 * What one ticket's work is called: its kind, but a platoon's or squad's lost
 * structure is troopers to replace. `word` is the view's own word for a kind.
 */
export function repairWorkLabel(
  {
    kind,
    location,
  }: {
    readonly kind: RepairTicketKind;
    readonly location?: string | null;
  },
  word: (kind: RepairTicketKind) => string = repairKindDisplayLabel,
): string {
  return kind === 'structure' && isTrooperLocation(location ?? '')
    ? 'Replacements'
    : word(kind);
}

/** Saved keys are combat locations; vehicles save the name itself. */
export function unitLocationDisplayLabel(location: string): string {
  return (
    trooperLocationName(location) ??
    getLocationDisplayName(location as CombatLocation) ??
    AIRCRAFT_LOCATION_LABEL[location] ??
    location
  );
}
