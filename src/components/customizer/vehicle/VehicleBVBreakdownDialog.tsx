/**
 * Vehicle BV Breakdown Dialog
 *
 * Surfaces every field on IVehicleBVBreakdown so players can audit how the
 * final BV was computed (required by spec: defensive, offensive, pilot
 * multiplier, turret modifier, final + supporting components).
 */

import React from 'react';

import type { IVehicleBVBreakdown } from '@/utils/construction/vehicle/vehicleBV';

import {
  BreakdownDivider,
  BreakdownRow,
  BreakdownSectionTitle,
  BVBreakdownDialogFrame,
} from '../tabs/BVBreakdownDialogParts';

interface VehicleBVBreakdownDialogProps {
  breakdown: IVehicleBVBreakdown;
  onClose: () => void;
}

export function VehicleBVBreakdownDialog({
  breakdown,
  onClose,
}: VehicleBVBreakdownDialogProps): React.ReactElement {
  return (
    <BVBreakdownDialogFrame onClose={onClose}>
      <BreakdownRow label="Final BV" value={breakdown.final} highlight />
      <BreakdownRow
        label="Pilot Multiplier"
        value={breakdown.pilotMultiplier.toFixed(2)}
      />

      <BreakdownDivider />

      <BreakdownSectionTitle>Defensive</BreakdownSectionTitle>
      <BreakdownRow label="Armor BV" value={breakdown.armorBV.toFixed(1)} />
      <BreakdownRow
        label="Structure BV"
        value={breakdown.structureBV.toFixed(1)}
      />
      <BreakdownRow
        label="Defensive Equipment"
        value={breakdown.defensiveEquipmentBV.toFixed(1)}
      />
      <BreakdownRow
        label="Defensive Factor (1 + TMM × 0.5/10)"
        value={breakdown.defensiveFactor.toFixed(3)}
        sub={`TMM ${breakdown.tmm}`}
      />
      <BreakdownRow
        label="Defensive Total"
        value={breakdown.defensive.toFixed(1)}
        highlight
      />

      <BreakdownDivider />

      <BreakdownSectionTitle>Offensive</BreakdownSectionTitle>
      <BreakdownRow
        label="Weapon BV"
        value={breakdown.weaponBV.toFixed(1)}
        sub={`turret mod ${breakdown.turretModifier.toFixed(3)}`}
      />
      <BreakdownRow label="Ammo BV" value={breakdown.ammoBV.toFixed(1)} />
      <BreakdownRow
        label="Offensive Equipment"
        value={breakdown.offensiveEquipmentBV.toFixed(1)}
      />
      <BreakdownRow
        label="Speed Factor"
        value={breakdown.speedFactor.toFixed(3)}
      />
      <BreakdownRow
        label="Offensive Total"
        value={breakdown.offensive.toFixed(1)}
        highlight
      />
    </BVBreakdownDialogFrame>
  );
}
