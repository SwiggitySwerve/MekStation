/** One unit of the chosen force: who pilots it, whether it can go, and why not. */
import { useId, type ReactElement } from 'react';

import type { ISoloRosterUnit } from '@/types/campaign/SoloOperations';

import { ReadinessReasonText } from '@/components/campaign/ReadinessReasonText';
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
        className="border-edge-press hover:border-border-theme-strong rounded-control flex min-h-[44px] flex-col justify-center border px-3 py-1"
        checked={checked}
        disabled={unit.status === 'blocked'}
        onChange={onToggle}
        aria-describedby={unit.reasons.length ? reasonsId : undefined}
        data-testid={`solo-deploy-unit-${unitId}`}
        label={
          <span className="flex flex-wrap gap-x-3">
            <span className="font-normal">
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
        <ul id={reasonsId} className="mt-1 ml-9 space-y-0.5">
          {unit.reasons.map((reason) => (
            <li key={reason.code}>
              <ReadinessReasonText {...reason} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
