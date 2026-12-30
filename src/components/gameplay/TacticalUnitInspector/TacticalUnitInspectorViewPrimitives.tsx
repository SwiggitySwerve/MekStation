import React from 'react';

import type { IInspectorProjection } from '@/types/gameplay/TacticalInspectorInterfaces';

import { AppIcon } from '@/components/ui/AppIcon';
import { nameEchoesUnitIdentity } from '@/utils/gameplay/unitIdentityName';

import { recordedUnitName } from '../recordedUnitName';

type FriendlyProjection = Extract<IInspectorProjection, { kind: 'friendly' }>;

type TargetProjection = Extract<IInspectorProjection, { kind: 'target' }>;

/** Only resolve a design when the projection grants its catalog reference. */
export function inspectorIdentity({
  name,
  chassis,
  unitId,
}: Pick<TargetProjection, 'name' | 'chassis' | 'unitId'>): {
  readonly name: string | null;
  readonly designation: string | null;
} {
  if (!chassis || !name) return { name, designation: null };
  const label = recordedUnitName(chassis);
  const design = label === chassis ? null : label;
  if (nameEchoesUnitIdentity({ id: unitId, name, unitRef: chassis })) {
    return { name: design ?? 'Unknown Contact', designation: null };
  }
  return {
    name,
    designation: design && !name.includes(design) ? design : null,
  };
}

interface InfoRowProps {
  readonly label: string;
  readonly testId: string;
  readonly children: React.ReactNode;
  readonly valueClassName?: string;
}

function InfoRow({
  label,
  testId,
  children,
  valueClassName = 'text-text-theme-primary',
}: InfoRowProps): React.ReactElement {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-text-theme-muted">{label}</span>
      <span className={valueClassName} data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

function heatStatusColor(heat: number): string {
  if (heat >= 20) return 'font-semibold text-red-600';
  return heat >= 10 ? 'font-normal text-amber-600' : 'text-text-theme-primary';
}

/** Only projected facts belong here. At rough intel shutdown is unknown. */
function StatusFlags({
  projection,
}: {
  readonly projection: FriendlyProjection | TargetProjection;
}): React.ReactElement | null {
  const wreck = projection.kind === 'target' && projection.destroyed;
  const flags = [
    {
      show: projection.destroyed,
      label: 'Destroyed',
      icon: 'destroyed',
      tone: 'text-tactical-danger',
    },
    {
      show: !wreck && projection.shutdown,
      label: 'Shutdown',
      icon: 'power',
      tone: 'text-tactical-warning',
    },
    {
      show: !wreck && projection.prone,
      label: 'Prone',
      icon: 'go-prone',
      tone: 'text-tactical-primary',
    },
    {
      show: projection.kind === 'friendly' && projection.isWithdrawing,
      label: 'Withdrawing',
      icon: 'sign-out',
      tone: 'text-tactical-warning',
    },
  ] as const;
  const visible = flags.filter(({ show }) => show);
  if (!visible.length) return null;

  return (
    <div
      className="flex flex-wrap gap-x-2 gap-y-1 text-xs font-semibold"
      data-testid="inspector-status-flags"
    >
      {visible.map(({ label, icon, tone }) => (
        <span
          key={label}
          className={`inline-flex items-center gap-1 whitespace-nowrap ${tone}`}
        >
          <AppIcon name={icon} size="inline" />
          {label}
        </span>
      ))}
    </div>
  );
}

/** Heat, armor and structure. Unknown heat is coloured as zero. */
function ExactStatRows({
  projection,
}: {
  readonly projection: Pick<
    TargetProjection,
    'heat' | 'totalArmorRemaining' | 'totalStructureRemaining'
  >;
}): React.ReactElement {
  return (
    <>
      <InfoRow
        label="Heat"
        testId="inspector-heat"
        valueClassName={heatStatusColor(projection.heat ?? 0)}
      >
        {projection.heat}
      </InfoRow>
      <InfoRow label="Armor" testId="inspector-armor">
        {projection.totalArmorRemaining}
      </InfoRow>
      <InfoRow label="Structure" testId="inspector-structure">
        {projection.totalStructureRemaining}
      </InfoRow>
    </>
  );
}

export type { FriendlyProjection, TargetProjection };

export { ExactStatRows, InfoRow, StatusFlags };
