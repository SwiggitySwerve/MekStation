/** What a Unit Condition Fix would change: values, repairs and the unit. */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IGmCampaignProjectedEffect } from '@/types/interventions';

import { Notice } from '@/components/ui';
import { KindSign } from '@/components/ui/LogKind';
import {
  locationNames,
  repairTicketLabel,
} from '@/lib/campaign/repair/repairLabels';
import {
  correctedByGm,
  repairChange,
  unitConditionChanges,
} from '@/lib/campaign/repair/unitConditionCorrection';
import { frameLost } from '@/lib/finances/beyondRepair';
import { plural } from '@/utils/formatting/plural';

type RepairEffect = Extract<
  IGmCampaignProjectedEffect,
  { family: 'repair-ticket' }
>;

/** The unit's condition before and after, when this is what is corrected. */
function conditionChange(events: readonly unknown[]) {
  const [unit] = events as readonly IGmCampaignProjectedEffect[];
  if (unit?.family !== 'base-unit-state') return undefined;
  const before = unit.before.combatState;
  const after = unit.after.combatState;
  return before && after ? { unitId: unit.unitId, before, after } : undefined;
}

/** The sentence over a preview that lists the changed values itself. */
export function unitConditionHeadline(
  events: readonly unknown[],
): string | undefined {
  const change = conditionChange(events);
  return change && `${correctedByGm(change.unitId)}.`;
}

/** "Left Arm Armor changed (34 to restore, 3.4 hours left)". */
function RepairRow({
  before,
  after,
}: Pick<RepairEffect, 'before' | 'after'>): React.ReactElement | null {
  if (!after) return null;
  const change = repairChange(before, after);
  const hours = Math.round((after.remainingHours ?? after.expectedHours) * 10);
  return (
    <li>
      {repairTicketLabel(after)}{' '}
      {change === 'cancelled' ? (
        <>
          <KindSign kind="cancelled" word="" /> cancelled
        </>
      ) : (
        `${change} (${after.pointsToRestore ?? 0} to restore, ${plural(hours / 10, 'hour')} left)`
      )}
    </li>
  );
}

export function GmUnitConditionPreview({
  events,
  maxStates,
}: {
  readonly events: readonly unknown[];
  readonly maxStates: ICampaign['unitMaxStates'];
}): React.ReactElement | null {
  const change = conditionChange(events);
  if (!change) return null;
  const { unitId, before, after } = change;
  const changes = unitConditionChanges(before, after, maxStates?.[unitId]);
  const lost = after.destroyedLocations.filter(
    (place) => !before.destroyedLocations.includes(place),
  );
  const repairs = (events as readonly IGmCampaignProjectedEffect[]).flatMap(
    (effect) => (effect.family === 'repair-ticket' ? [effect] : []),
  );
  return (
    <div
      className="text-text-theme-secondary mt-3 space-y-3 text-sm"
      data-testid="gm-ledger-preview-condition"
    >
      {changes.length > 0 ? (
        <div>
          <h4 className="text-text-theme-primary font-semibold">Changes</h4>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {changes.map(({ label, from, to }, index) => (
              <li
                key={index}
                className={to < from ? 'text-red-300' : 'text-emerald-300'}
              >
                {label}: {from} → {to}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {lost.length > 0 ? (
        <p>
          Destroyed with all equipment and ammunition: {locationNames(lost)}.
        </p>
      ) : null}
      {frameLost(after) ? (
        <Notice tone="warning">
          This destroys the unit for good: what holds it together is gone, and
          no repair brings it back. Only another correction can.
        </Notice>
      ) : null}
      {repairs.length > 0 ? (
        <div>
          <h4 className="text-text-theme-primary font-semibold">Repairs</h4>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {repairs.map((effect) => (
              <RepairRow key={effect.ticketId} {...effect} />
            ))}
          </ul>
          <p className="mt-2">
            Parts in your stores and parts on order stay yours. Nothing is paid
            back and nothing is paid again.
          </p>
        </div>
      ) : null}
    </div>
  );
}
