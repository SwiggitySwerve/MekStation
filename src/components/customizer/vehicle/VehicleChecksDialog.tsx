import React from 'react';

import type { CustomizerTabId } from '@/hooks/useCustomizerRouter';
import type { VehicleValidationResult } from '@/utils/construction/vehicle/vehicleValidation';
import type { VehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';

import { Disclosure } from '@/components/ui/Disclosure';

import type { useBuildStatusPanel } from '../shared/useBuildStatusPanel';

import { getBuildStatusSummary } from '../shared/buildStatusSummary';
import { usePhoneSaveDetails } from '../shared/usePhoneSaveDetails';
import { ValidationSummaryPanel } from '../shared/ValidationSummaryPanel';
import { VehicleChecksContext } from './vehicleCheckFeedback';
import { formatVehicleWeight } from './VehicleStatusBar.utils';

interface IVehicleChecksDialogProps {
  readonly result: VehicleValidationResult;
  readonly weights: VehicleWeightBreakdown;
  readonly weightTitle: string;
  readonly kilogramStandard: boolean;
  readonly panel: ReturnType<typeof useBuildStatusPanel>;
  readonly unitName: string;
  readonly onNavigate?: (tabId: CustomizerTabId) => void;
}

// Labels for the owner's additive terms. Never re-sum them or count mounted
// turret equipment a second time. Unstated optional terms have no row.
const WEIGHT_ROWS = [
  ['structure', 'Structure'],
  ['engine', 'Engine'],
  ['controls', 'Controls'],
  ['lift', 'Lift'],
  ['armor', 'Armor'],
  ['equipment', 'Equipment'],
  ['turret', 'Turret mechanism'],
  ['secondaryTurret', 'Secondary turret mechanism'],
  ['powerAmplifiers', 'Power amplifiers'],
  ['heatSinks', 'Heat sinks'],
  ['carryingSpace', 'Carrying space'],
  ['fuel', 'Fuel'],
] as const;

export function VehicleChecksDialog({
  result,
  weights,
  weightTitle,
  kilogramStandard,
  panel,
  unitName,
  onNavigate,
}: IVehicleChecksDialogProps): React.ReactElement {
  const issues = React.useContext(VehicleChecksContext);
  const saveDetails = usePhoneSaveDetails();
  const summary = getBuildStatusSummary(
    {
      errorCount: result.errors.length,
      warningCount: result.warnings.length,
      infoCount: 0,
    },
    [],
  );
  return (
    <ValidationSummaryPanel
      {...panel.panelProps}
      summary={summary}
      unitName={unitName}
      notes={[]}
      shown={panel.showAll ? issues : issues.slice(0, 5)}
      totalIssues={issues.length}
      validationUnavailable={false}
      incomplete={!result.isComplete}
      issueDestinations={({ fixTab }) =>
        onNavigate && fixTab
          ? [
              {
                tabId: fixTab,
                onSelect: () => {
                  panel.close();
                  onNavigate(fixTab);
                },
              },
            ]
          : []
      }
      noteDestinations={() => []}
      details={
        <>
          {!result.isComplete && (
            <p className="text-warning py-2 text-sm">
              {weightTitle}. Review unresolved equipment or mass inputs.
            </p>
          )}
          <Disclosure title="Weight breakdown">
            <dl className="text-sm">
              {WEIGHT_ROWS.map(([field, label]) => {
                const value = weights[field];
                if (value === undefined || value === 0) return null;
                return (
                  <div
                    key={field}
                    className="flex justify-between gap-2 py-0.5"
                  >
                    <dt>{label}</dt>
                    <dd className="shrink-0 tabular-nums">
                      {formatVehicleWeight(
                        value,
                        false,
                        false,
                        kilogramStandard,
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {result.isComplete && (
              <p className="border-border-theme-subtle mt-2 border-t pt-2 text-right text-sm font-medium tabular-nums">
                {weightTitle}
              </p>
            )}
          </Disclosure>
          {saveDetails}
        </>
      }
    />
  );
}
