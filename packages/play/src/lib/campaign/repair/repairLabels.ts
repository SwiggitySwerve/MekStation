/** The words for a unit's locations and for the work of its repairs. */
import type {
  IRepairTicket,
  RepairTicketKind,
} from '@/types/campaign/RepairTicket';
import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

import { getLocationDisplayName } from '@/utils/gameplay/hitLocation';
import {
  isTrooperLocation,
  trooperLocationName,
} from '@/utils/gameplay/infantry/smallUnitLocations';

import { ammoBinTitle } from './partDisplayName';

export const REPAIR_KIND_LABEL: Readonly<Record<RepairTicketKind, string>> = {
  armor: 'Armor',
  structure: 'Structure',
  component: 'Component',
  ammo: 'Ammunition',
  'heat-recovery': 'Heat Recovery',
};

/** Unknown saved values fall back to the raw value. */
export function repairKindDisplayLabel(kind: RepairTicketKind): string {
  return REPAIR_KIND_LABEL[kind] ?? kind;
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

/** Saved keys are combat locations; vehicles save the name itself. */
export function unitLocationDisplayLabel(location: string): string {
  return (
    trooperLocationName(location) ??
    getLocationDisplayName(location as CombatLocation) ??
    AIRCRAFT_LOCATION_LABEL[location] ??
    location
  );
}

const NAMES = new Intl.ListFormat('en', { type: 'conjunction' });

/** "Left Torso and Left Arm": the names of locations in a sentence. */
export function locationNames(locations: readonly string[]): string {
  return NAMES.format(locations.map(unitLocationDisplayLabel));
}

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

/** What a ticket repairs: "Left Arm Armor", "Medium Laser, Head". */
export function repairTicketLabel(
  ticket: Pick<
    IRepairTicket,
    'ammoBinId' | 'componentName' | 'kind' | 'location'
  >,
): string {
  const { ammoBinId, componentName, location } = ticket;
  const place = location && unitLocationDisplayLabel(location);
  if (componentName)
    return place ? `${componentName}, ${place}` : componentName;
  const work = repairWorkLabel(ticket);
  return (
    (ammoBinId && ammoBinTitle(ammoBinId)) ||
    (place ? `${place} ${work}` : work)
  );
}
