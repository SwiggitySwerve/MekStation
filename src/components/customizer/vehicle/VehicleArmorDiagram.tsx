/**
 * VehicleArmorDiagram
 *
 * Full per-type armor diagram for ground vehicles, VTOLs, and support vehicles.
 * Renders 4 base locations (Front/Left/Right/Rear) plus conditional locations:
 *   - Turret      when turret is configured (any non-CHIN turret type)
 *   - Chin Turret when turret.type === TurretType.CHIN
 *   - Rotor       when motionType === VTOL
 *
 * Shows the result only: the rows of the armor tab are the one place to edit.
 */

import React, { useMemo } from 'react';

import { useVehicleStore } from '@/stores/useVehicleStore';
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import {
  getMaxVehicleArmorForLocation,
  getVehicleArmorEditorLayout,
  type VehicleArmorLocation,
} from '@/utils/construction/vehicle/editorArmor';

import { ArmorLocationBlock } from '../armor/ArmorLocationBlock';
import { VehicleSixSideArmorDiagram } from './VehicleSixSideArmorDiagram';

// =============================================================================
// Types
// =============================================================================

interface VehicleArmorDiagramProps {
  className?: string;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Visual armor diagram for vehicles.
 * Displays all active locations with their pips and points.
 */
export function VehicleArmorDiagram({
  className = '',
}: VehicleArmorDiagramProps): React.ReactElement {
  const motionType = useVehicleStore((s) => s.motionType);
  const unitType = useVehicleStore((s) => s.unitType);
  const turret = useVehicleStore((s) => s.turret);
  const secondaryTurret = useVehicleStore((s) => s.secondaryTurret);
  const armorAllocation = useVehicleStore((s) => s.armorAllocation);
  const tonnage = useVehicleStore((s) => s.tonnage);
  const usesBarArmor = useVehicleStore((s) => s.usesBarArmor);

  const armorProfile = useMemo(
    () =>
      getVehicleArmorProfile({
        tonnage,
        unitType,
        motionType,
        turret,
        secondaryTurret,
        usesBarArmor,
      }),
    [tonnage, unitType, motionType, turret, secondaryTurret, usesBarArmor],
  );
  const { isVTOL, hasTurret, isChinTurret } = armorProfile;
  const hasSecondaryTurret = armorProfile.hasSecondaryTurret ?? false;
  const layout = getVehicleArmorEditorLayout(armorProfile);

  return (
    <div
      className={`bg-surface-base border-border-theme-subtle flex min-w-0 flex-col gap-4 rounded-lg border p-4 ${className}`}
      data-testid="vehicle-armor-diagram"
    >
      {/* Top-down vehicle schematic */}
      <div className="flex justify-center">
        {layout.isSixSide && (
          <VehicleSixSideArmorDiagram
            locations={layout.locations}
            allocation={armorAllocation}
            hasTurret={hasTurret}
            hasSecondaryTurret={hasSecondaryTurret}
          />
        )}
        <svg
          viewBox="0 0 160 200"
          className={`w-full max-w-[160px] ${layout.isSixSide ? 'hidden' : ''}`}
          aria-hidden="true"
        >
          {/* Vehicle body */}
          <rect
            x="35"
            y="50"
            width="90"
            height="120"
            rx="6"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1.5"
          />
          {/* Front wedge */}
          <path
            d="M 50 50 L 80 20 L 110 50"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1.5"
          />
          {/* Rear bar */}
          <rect
            x="45"
            y="170"
            width="70"
            height="14"
            rx="3"
            className="fill-surface-raised stroke-border-theme"
            strokeWidth="1.5"
          />
          {/* Turret ring (chin turret renders as a smaller forward-mounted ring) */}
          {hasTurret && !isChinTurret && (
            <circle
              cx="80"
              cy="110"
              r="20"
              className="fill-amber-900/30 stroke-amber-500"
              strokeWidth="1.5"
            />
          )}
          {hasTurret && isChinTurret && (
            <circle
              cx="80"
              cy="55"
              r="10"
              className="fill-amber-900/30 stroke-amber-500"
              strokeWidth="1.5"
            />
          )}
          {hasSecondaryTurret && !isVTOL && (
            <circle
              cx="80"
              cy="75"
              r="13"
              className="fill-orange-900/30 stroke-orange-500"
            />
          )}
          {/* Rotor dashes for VTOL */}
          {isVTOL && (
            <ellipse
              cx="80"
              cy="110"
              rx="36"
              ry="12"
              className="fill-transparent stroke-sky-400"
              strokeWidth="1"
              strokeDasharray="5 3"
            />
          )}
          {/* Direction arrow */}
          <path
            d="M 80 28 L 76 36 L 80 33 L 84 36 Z"
            fill="#22d3ee"
            opacity="0.7"
          />
        </svg>
      </div>

      {/* Location blocks grid */}
      <div className="grid grid-cols-2 gap-3">
        {layout.locations.map(({ location: key, label }) => {
          const current = (armorAllocation as Record<string, number>)[key] ?? 0;
          const max = getMaxVehicleArmorForLocation({
            tonnage,
            location: key as VehicleArmorLocation,
            profile: armorProfile,
          });
          const accentClass =
            key === VehicleLocation.TURRET
              ? 'text-amber-400'
              : key === VehicleLocation.TURRET_2
                ? 'text-orange-400'
                : key === VTOLLocation.ROTOR
                  ? 'text-sky-400'
                  : 'text-cyan-400';

          return (
            <div key={key} className="flex flex-col gap-1">
              <ArmorLocationBlock
                className="[&_span]:normal-case"
                label={label}
                current={current}
                max={max}
                accentClass={accentClass}
                showPips={!layout.isSixSide}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
