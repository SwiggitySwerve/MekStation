import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
/**
 * One owner for whether a solo roster unit can deploy. The desk shows these
 * reasons and the launch preview refuses on the first blocker, so a unit the
 * desk offers is one the preview accepts on the same saved roster.
 */
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';

import {
  readinessStatusFromReasons,
  selectUnitReadiness,
  type IMissionReadinessReason,
  type IUnitReadiness,
  type ReadinessAuthority,
  type ReadinessCampaignFacts,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { isTrooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';

export interface ISoloUnitReadinessInput {
  readonly unit: IRosterUnitProjection;
  /** The roster pilot named by the unit, when the roster has one. */
  readonly pilot?: SerializedCampaignRosterEntry;
  readonly campaign: ReadinessCampaignFacts;
  readonly authority: ReadinessAuthority;
}

function blocker(
  unit: IRosterUnitProjection,
  code: string,
  message: string,
): IMissionReadinessReason {
  return { code, message, severity: 'blocker', subjectId: unit.unitId };
}

/**
 * Campaign readiness plus the deployment limits of the solo path: the roster
 * pilot must name this unit and design, and the saved condition must exist,
 * belong to this unit and hold no destroyed location or component. A squad with
 * dead troopers deploys with the others.
 */
export function selectSoloUnitReadiness({
  unit,
  pilot,
  campaign,
  authority,
}: ISoloUnitReadinessInput): IUnitReadiness {
  const { unitId } = unit;
  const leading: IMissionReadinessReason[] = [];
  const trailing: IMissionReadinessReason[] = [];
  if (
    pilot &&
    (pilot.assignedUnitId !== unitId ||
      (pilot.unitRef !== undefined &&
        (!unit.unitRef ||
          !sameNormalizedUnitIdentity(pilot.unitRef, unit.unitRef))))
  )
    leading.push(
      blocker(
        unit,
        'pilot_assignment_mismatch',
        'The assigned pilot does not match the campaign roster',
      ),
    );
  const state = campaign.unitCombatStates?.[unitId];
  const invalid = state !== undefined && state?.unitId !== unitId;
  if (invalid)
    leading.push(
      blocker(unit, 'unit_condition_invalid', 'Invalid unit combat condition'),
    );
  const base = selectUnitReadiness({ unit, pilot, campaign, authority });
  if (state === undefined) {
    if (base.readiness !== 'Ready')
      trailing.push(
        blocker(
          unit,
          'unit_condition_missing',
          'Missing unit combat condition',
        ),
      );
  } else if (
    !invalid &&
    (deriveRosterReadiness(state, campaign.unitMaxStates?.[unitId]) ===
      'Destroyed' ||
      !state.destroyedLocations.every(isTrooperLocation) ||
      state.destroyedComponents.length)
  )
    trailing.push(
      blocker(
        unit,
        'unit_condition_unrepresentable',
        'This unit has destroyed locations or components that cannot be deployed',
      ),
    );
  if (!leading.length && !trailing.length) return base;
  const reasons = [...leading, ...base.reasons, ...trailing];
  return { ...base, reasons, status: readinessStatusFromReasons(reasons) };
}

/** The first blocker message, as the launch preview reports it. */
export function soloDeploymentBlocker(
  readiness: IUnitReadiness,
): string | undefined {
  if (readiness.status !== 'blocked') return undefined;
  return (
    readiness.reasons.find((reason) => reason.severity === 'blocker')
      ?.message ?? 'Unit cannot deploy'
  );
}
