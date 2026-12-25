/** What a Unit Condition Fix would change: values, repairs and the unit. */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IGmCampaignProjectedEffect } from '@/types/interventions';

import { Notice } from '@/components/ui';
import { unitConditionChanges } from '@/lib/campaign/repair/unitConditionCorrection';
import { frameLost } from '@/lib/finances/beyondRepair';

import { campaignLogLine } from '../campaignLogLine';
import { CampaignLogWords, useReadableMessage } from '../CampaignLogRow';

/** "12 points, 1.2 hours" of a repair as it will be. */
function workLeft(
  effect: Extract<IGmCampaignProjectedEffect, { family: 'repair-ticket' }>,
): string {
  const { after } = effect;
  if (!after || after.status === 'cancelled') return '';
  const hours = Math.round((after.remainingHours ?? after.expectedHours) * 10);
  return ` ${after.pointsToRestore ?? 0} to restore, ${hours / 10} hours left.`;
}

export function GmUnitConditionPreview({
  events,
  maxStates,
}: {
  readonly events: readonly unknown[];
  readonly maxStates: ICampaign['unitMaxStates'];
}): React.ReactElement | null {
  const readable = useReadableMessage();
  const [unit, ...rest] = events as readonly IGmCampaignProjectedEffect[];
  if (unit?.family !== 'base-unit-state') return null;
  const before = unit.before.combatState;
  const after = unit.after.combatState;
  if (!before || !after) return null;
  const changes = unitConditionChanges(before, after, maxStates?.[unit.unitId]);
  const repairs = rest.flatMap((effect) =>
    effect.family === 'repair-ticket' ? [effect] : [],
  );
  return (
    <div
      className="text-text-theme-secondary mt-3 space-y-3 text-sm"
      data-testid="gm-ledger-preview-condition"
    >
      {changes.length > 0 ? (
        <ul className="grid list-disc gap-x-6 gap-y-1 pl-5 sm:grid-cols-2">
          {changes.map(({ label, from, to }) => (
            <li
              key={label}
              className={to < from ? 'text-red-300' : 'text-emerald-300'}
            >
              {label}: {from} -&gt; {to}
            </li>
          ))}
        </ul>
      ) : null}
      {frameLost(after) ? (
        <Notice tone="warning">
          This destroys the unit for good: what holds it together is gone, and
          no repair brings it back. Only another correction can.
        </Notice>
      ) : null}
      {repairs.length > 0 ? (
        <div>
          <h4 className="text-text-theme-primary font-medium">Repairs</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {repairs.map((effect) => (
              <li key={effect.ticketId}>
                <CampaignLogWords
                  parts={
                    campaignLogLine('technical', readable(effect.publicSummary))
                      .parts
                  }
                />
                {workLeft(effect)}
              </li>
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
