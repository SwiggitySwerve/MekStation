/** One unit of the chosen force: who pilots it, whether it can go, and why not. */
import { useId, type ReactElement } from 'react';

import type { ISoloRosterUnit } from '@/types/campaign/SoloOperations';

import { Checkbox } from '@/components/ui';

import { variantSuffix } from '../roster/soloRosterModel';
import { READINESS_LABEL } from './soloDeploymentModel';

export function UnitChoice({
  unit,
  pilotName,
  checked,
  onToggle,
}: {
  readonly unit: ISoloRosterUnit;
  readonly pilotName: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  const reasonsId = useId();
  const { unitId, unitName, chassisVariant } = unit.unit;
  const variant = variantSuffix(unitName, chassisVariant);
  return (
    <li>
      <Checkbox
        className="border-border-theme-subtle hover:border-border-theme flex min-h-[44px] flex-col justify-center rounded-lg border px-3 py-1"
        checked={checked}
        disabled={unit.status === 'blocked'}
        onChange={onToggle}
        aria-describedby={unit.reasons.length ? reasonsId : undefined}
        data-testid={`solo-deploy-unit-${unitId}`}
        label={
          <span className="flex flex-wrap gap-x-3">
            <span className="font-medium">
              {variant ? `${unitName} ${variant}` : unitName}
            </span>
            <span className="sr-only">, </span>
            <span className="text-text-theme-secondary">{pilotName}</span>
            <span className="sr-only">, </span>
            <span className="text-text-theme-muted">
              {READINESS_LABEL[unit.status]}
            </span>
          </span>
        }
      />
      {unit.reasons.length > 0 && (
        <ul id={reasonsId} className="mt-1 ml-10 space-y-0.5 text-xs">
          {unit.reasons.map((reason) => (
            <li
              key={reason.code}
              className={
                reason.severity === 'blocker'
                  ? 'text-red-400'
                  : 'text-text-theme-secondary'
              }
            >
              {`${reason.severity === 'blocker' ? 'Blocker' : 'Note'}: ${reason.message}`}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
