import React from 'react';

import type { getVehicleTurretMechanismFigures } from '@/utils/construction/vehicle/turret';

import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
import { resolveCatalogMountedEquipment } from '@/services/equipment/catalogMountedEquipment';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { computeVehicleWeightFigures } from '@/utils/construction/vehicle/weightComposition';
import { formatTons } from '@/utils/formatting';

import { EQUIPMENT_DATA_UNAVAILABLE_TEXT } from '../shared/unitStatStatus';
import { customizerStyles as cs } from '../styles';
import { formatVehicleWeight } from './VehicleStatusBar.utils';

interface TurretFigurePanelProps {
  title: string;
  installed: boolean;
  mounted: number | null;
  equipment: number | null;
  mechanism: number | null;
  summary: ReturnType<typeof getVehicleTurretMechanismFigures>;
  isOmni: boolean;
  overloaded: boolean | null;
  isReady: boolean;
  isUnavailable?: boolean;
}

/** Presentation only; every mass and overload decision comes from construction. */
export function TurretFigurePanel({
  title,
  installed,
  mounted,
  equipment,
  mechanism,
  summary,
  isOmni,
  overloaded,
  isReady,
  isUnavailable = false,
}: TurretFigurePanelProps): React.ReactElement {
  const isLoading = !isReady && !isUnavailable;
  const pending =
    isLoading && equipment === null && summary.issues.length === 0;
  const formattedAllowance =
    summary.allowance === null ? '—' : formatTons(summary.allowance, 0);
  const allowanceText = !isOmni
    ? 'Not applicable'
    : formattedAllowance === '—'
      ? 'Unknown'
      : formattedAllowance;
  const figures = [
    [
      'Mounted Equipment',
      formatVehicleWeight(mounted, isLoading, isUnavailable),
    ],
    [
      'Qualifying Equipment',
      formatVehicleWeight(equipment, isLoading, isUnavailable),
    ],
    [
      'Mechanism Weight',
      formatVehicleWeight(
        mechanism,
        pending,
        isUnavailable && equipment === null && summary.issues.length === 0,
      ),
    ],
    ['Omni Allowance', allowanceText],
    ...(isOmni
      ? [
          [
            'Required Mechanism Mass',
            formatVehicleWeight(
              summary.required,
              isLoading && equipment === null && summary.issues.length === 0,
              isUnavailable &&
                equipment === null &&
                summary.issues.length === 0,
            ),
          ],
          [
            'Remaining Allowance',
            formatVehicleWeight(
              summary.remaining,
              isLoading &&
                summary.required === null &&
                summary.allowance !== null &&
                summary.issues.length === 0,
              isUnavailable &&
                summary.required === null &&
                summary.allowance !== null &&
                summary.issues.length === 0,
            ),
          ],
        ]
      : []),
  ];
  return (
    <section
      aria-label={`${title} Figures`}
      className={`${cs.panel.summary} min-w-0`}
    >
      <h4 className={`${cs.text.label} mb-2 font-medium`}>{title} Figures</h4>
      <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        {figures.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className={cs.text.label}>{label}</dt>
            <dd
              className={`${value === 'Unknown' || value === 'Loading' || value === EQUIPMENT_DATA_UNAVAILABLE_TEXT ? cs.text.valueWarning : overloaded ? cs.text.valueNegative : cs.text.value} min-w-0 break-words`}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {!installed && (
        <p className={`${cs.text.label} mt-2`}>No turret installed.</p>
      )}
      {overloaded && (
        <p className={`${cs.text.valueNegative} mt-2 text-sm`}>
          Mechanism allowance exceeded.
        </p>
      )}
    </section>
  );
}

export function VehicleTurretFigures({
  isVTOL,
}: {
  isVTOL: boolean;
}): React.ReactElement {
  const state = useVehicleStore((s) => s);
  const { turret, secondaryTurret, isOmni } = state;
  const { isReady, status } = useEquipmentRegistry();
  const isUnavailable = status === 'failed';
  const weights = computeVehicleWeightFigures(state, (id, isAmmo) =>
    resolveCatalogMountedEquipment(id, isAmmo, isReady),
  );
  // Weight left on a turret that is gone still needs its figures.
  const showPrimary = turret !== null || weights.turretMounted !== 0;
  const showSecondary =
    !isVTOL &&
    (secondaryTurret !== null || weights.secondaryTurretMounted !== 0);
  return (
    <div className="mt-4 min-w-0 space-y-3">
      {showPrimary && (
        <TurretFigurePanel
          title={isVTOL ? 'Chin Turret' : 'Primary Turret'}
          installed={turret !== null}
          mounted={weights.turretMounted}
          equipment={weights.turretEquipment}
          mechanism={weights.turret}
          summary={weights.primarySummary}
          isOmni={isOmni}
          overloaded={weights.primaryAllowanceOverloaded}
          isReady={isReady}
          isUnavailable={isUnavailable}
        />
      )}
      {showSecondary && (
        <TurretFigurePanel
          title="Secondary Turret"
          installed={secondaryTurret !== null}
          mounted={weights.secondaryTurretMounted}
          equipment={weights.secondaryTurretEquipment}
          mechanism={weights.secondaryTurret}
          summary={weights.secondarySummary}
          isOmni={isOmni}
          overloaded={weights.secondaryAllowanceOverloaded}
          isReady={isReady}
          isUnavailable={isUnavailable}
        />
      )}
    </div>
  );
}
