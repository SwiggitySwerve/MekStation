/**
 * Enrollment facts shared by the creation wizard's local submit and the
 * server-side solo enrollment: pilot naming, vault pilot defaults, the
 * initial roster entry and the wizard's pilot-assignment resolution.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  DEFAULT_PILOT_SKILLS,
  type ICreatePilotOptions,
  PilotType,
} from '@/types/pilot';
import { itemAt } from '@/utils/indexed';

/** Unit id -> pilot id. */
export type WizardPilotAssignments = Record<string, string>;

/** Enrolled pilots are named by their wizard position. */
export function wizardPilotName(index: number): string {
  return `MechWarrior ${index + 1}`;
}

/** Vault registration options for an enrolled wizard pilot. */
export function wizardPilotOptions(name: string): ICreatePilotOptions {
  return {
    identity: { name },
    type: PilotType.Persistent,
    skills: DEFAULT_PILOT_SKILLS,
    startingXp: 0,
    rank: 'MechWarrior',
  };
}

export type InitialRosterPilotEntry<THireDate> = Pick<
  ICampaignRosterEntry,
  | 'pilotId'
  | 'pilotName'
  | 'status'
  | 'wounds'
  | 'xp'
  | 'campaignXpEarned'
  | 'campaignKills'
  | 'campaignMissions'
  | 'recoveryTime'
  | 'primaryRole'
  | 'rankIndex'
> & { readonly hireDate: THireDate };

/**
 * A freshly enrolled pilot's roster state. The hire date stays in the
 * caller's representation (a `Date` in the store, ISO text in an envelope);
 * callers add `assignedUnitId` in their own shape. `trade` is what their unit
 * asks for, or the one chosen for a reserve.
 */
export function initialRosterPilotEntry<THireDate>(
  pilotId: string,
  pilotName: string,
  hireDate: THireDate,
  trade: CampaignPersonnelRole = CampaignPersonnelRole.PILOT,
): InitialRosterPilotEntry<THireDate> {
  return {
    pilotId,
    pilotName,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    recoveryTime: 0,
    hireDate,
    primaryRole: trade,
    rankIndex: 0,
  };
}

export function getAssignedUnitIdForPilot(
  assignments: WizardPilotAssignments,
  pilotId: string,
): string | undefined {
  return Object.entries(assignments).find(([, assignedPilotId]) => {
    return assignedPilotId === pilotId;
  })?.[0];
}

/** A lone unit and a lone pilot pair up when nothing was assigned. */
export function resolvePilotAssignmentsForSubmit({
  pilotAssignments,
  selectedPilots,
  selectedUnits,
}: {
  pilotAssignments: WizardPilotAssignments;
  selectedPilots: readonly { readonly id: string }[];
  selectedUnits: readonly { readonly id: string }[];
}): WizardPilotAssignments {
  if (
    Object.keys(pilotAssignments).length === 0 &&
    selectedUnits.length === 1 &&
    selectedPilots.length === 1
  ) {
    return {
      [itemAt(selectedUnits, 0).id]: itemAt(selectedPilots, 0).id,
    };
  }

  return pilotAssignments;
}

export interface WizardAssignmentCheck {
  readonly assignments: WizardPilotAssignments;
  /** Every refusal, in the order the server meets them. */
  readonly issues: readonly string[];
}

/**
 * Resolve the submitted assignments and list why they would be refused:
 * duplicate or shared ids, an assignment naming an unknown unit or pilot, a
 * pilot in two units, or a unit without a pilot. The server refuses the
 * first issue; the wizard lists them all.
 */
export function checkWizardAssignments({
  pilotAssignments,
  selectedPilots,
  selectedUnits,
}: {
  pilotAssignments: WizardPilotAssignments;
  selectedPilots: readonly { readonly id: string }[];
  selectedUnits: readonly { readonly id: string; readonly name: string }[];
}): WizardAssignmentCheck {
  const issues: string[] = [];
  const unitIds = new Set(selectedUnits.map((unit) => unit.id));
  const pilotIds = new Set(selectedPilots.map((pilot) => pilot.id));
  if (unitIds.size !== selectedUnits.length)
    issues.push('Each roster unit needs its own id.');
  if (pilotIds.size !== selectedPilots.length)
    issues.push('Each pilot needs its own id.');
  if ([...pilotIds].some((id) => unitIds.has(id)))
    issues.push('A pilot id cannot name a roster unit.');
  const assignments = resolvePilotAssignmentsForSubmit({
    pilotAssignments,
    selectedPilots,
    selectedUnits,
  });
  const assigned = new Set<string>();
  for (const [unitId, pilotId] of Object.entries(assignments)) {
    if (!unitIds.has(unitId) || !pilotIds.has(pilotId))
      issues.push(
        `Assignment ${unitId} -> ${pilotId} names an unknown unit or pilot.`,
      );
    else if (assigned.has(pilotId))
      issues.push(`Pilot ${pilotId} has two units.`);
    else assigned.add(pilotId);
  }
  for (const unit of selectedUnits) {
    // Own keys only: ids such as `constructor` name inherited members.
    if (!Object.hasOwn(assignments, unit.id) || !assignments[unit.id])
      issues.push(`Assign a pilot to "${unit.name}".`);
  }
  return { assignments, issues };
}
