/**
 * Vehicle BV Breakdown Dialog
 *
 * Modal dialog showing the full vehicle Battle Value breakdown.
 *
 * Surfaces every field on IVehicleBVBreakdown so players can audit how the
 * final BV was computed (required by spec: defensive, offensive, pilot
 * multiplier, turret modifier, final + supporting components).
 */

import React from 'react';

import type { IVehicleBVBreakdown } from '@/utils/construction/vehicle/vehicleBV';

import { AppIcon } from '@/components/ui/AppIcon';

import { BreakdownDialogShell } from '../tabs/BreakdownDialogShell';

// =============================================================================
// Types
// =============================================================================

interface VehicleBVBreakdownDialogProps {
  breakdown: IVehicleBVBreakdown;
  onClose: () => void;
}

interface BreakdownRowProps {
  label: string;
  value: number | string;
  sub?: string;
  highlight?: boolean;
}

// =============================================================================
// Helpers
// =============================================================================

function SectionTitle({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="text-text-theme-secondary text-xs font-semibold tracking-wide uppercase">
      {children}
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  sub,
  highlight,
}: BreakdownRowProps): React.ReactElement {
  return (
    <div
      className={`flex items-baseline justify-between ${highlight ? 'text-text-theme-primary font-semibold' : 'text-text-theme-secondary'}`}
    >
      <span>
        {label}
        {sub && (
          <span className="text-text-theme-secondary ml-2 text-xs">
            ({sub})
          </span>
        )}
      </span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

// =============================================================================
// Dialog
// =============================================================================

export function VehicleBVBreakdownDialog({
  breakdown,
  onClose,
}: VehicleBVBreakdownDialogProps): React.ReactElement {
  return (
    <BreakdownDialogShell
      onClose={onClose}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-surface-deep/80"
      panelClassName="bg-surface-base border-border-theme-subtle max-h-[80vh] w-[480px] max-w-[90vw] overflow-auto rounded-lg border p-6 shadow-2xl"
      labelledBy="vehicle-bv-dialog-title"
    >
      <div className="mb-4 flex items-start justify-between">
        <h2
          id="vehicle-bv-dialog-title"
          className="text-text-theme-primary text-xl font-semibold"
        >
          Battle Value Breakdown
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="text-text-theme-secondary hover:text-text-theme-primary"
          aria-label="Close"
        >
          {' '}
          <AppIcon name="close" size="control" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-3 text-sm">
        <BreakdownRow label="Final BV" value={breakdown.final} highlight />
        <BreakdownRow
          label="Pilot Multiplier"
          value={breakdown.pilotMultiplier.toFixed(2)}
        />

        <div className="border-border-theme-subtle my-3 border-t" />

        <SectionTitle>Defensive</SectionTitle>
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

        <div className="border-border-theme-subtle my-3 border-t" />

        <SectionTitle>Offensive</SectionTitle>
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
      </div>
    </BreakdownDialogShell>
  );
}

export default VehicleBVBreakdownDialog;
