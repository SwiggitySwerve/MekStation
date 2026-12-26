import React from 'react';

import type { TargetProjection } from './TacticalUnitInspectorViewPrimitives';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import {
  InfoRow,
  StatusFlags,
  heatStatusColor,
} from './TacticalUnitInspectorViewPrimitives';

export const TARGET_BAND_LABEL: Record<TargetProjection['damageBand'], string> =
  {
    pristine: 'Pristine',
    'lightly-damaged': 'Lightly Damaged',
    'moderately-damaged': 'Moderately Damaged',
    'heavily-damaged': 'Heavily Damaged',
    crippled: 'Crippled',
  };

const TARGET_BAND_COLOR: Record<string, string> = {
  pristine: 'text-tactical-success',
  'lightly-damaged': 'text-tactical-success',
  'moderately-damaged': 'text-tactical-primary',
  'heavily-damaged': 'text-tactical-opposing',
  crippled: 'text-tactical-danger',
};

function TargetHeader({
  projection,
  loss,
}: {
  readonly loss: boolean;
  readonly projection: TargetProjection;
}): React.ReactElement {
  return (
    <header className="border-tactical-opposing/40 border-b pb-2">
      <span className="sr-only">Opposing unit:</span>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div
          className="text-tactical-opposing text-sm font-semibold"
          data-testid="inspector-unit-name"
        >
          {projection.name}
        </div>
        {loss && <TargetStatusFlags projection={projection} />}
      </div>
      {projection.chassis !== null && (
        <div
          className="text-text-theme-muted text-xs"
          data-testid="inspector-chassis"
        >
          {projection.chassis}
        </div>
      )}
      {!projection.isExact && (
        <div className="text-text-theme-secondary text-xs italic">
          Rough intel
        </div>
      )}
    </header>
  );
}

function DamageBandRow({
  projection,
  smallUnit,
}: {
  readonly projection: TargetProjection;
  readonly smallUnit: boolean;
}): React.ReactElement {
  // The band measures total armor, or surviving troopers for infantry.
  // A silhouette must not identify the unit family through this label.
  const label = !projection.name
    ? 'Condition'
    : smallUnit
      ? projection.isExact
        ? 'Trooper Strength'
        : 'Condition'
      : 'Overall Armor';
  return (
    <InfoRow
      label={label}
      testId="inspector-damage-band"
      valueClassName={`font-medium ${TARGET_BAND_COLOR[projection.damageBand] ?? 'text-text-theme-primary'}`}
    >
      {TARGET_BAND_LABEL[projection.damageBand] ?? projection.damageBand}
    </InfoRow>
  );
}

function TargetExactFields({
  projection,
}: {
  readonly projection: TargetProjection;
}): React.ReactElement | null {
  if (!projection.isExact) return null;

  const heat = projection.heat ?? 0;
  return (
    <>
      <InfoRow
        label="Heat"
        testId="inspector-heat"
        valueClassName={heatStatusColor(heat)}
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

function TargetStatusFlags({
  projection,
}: {
  readonly projection: TargetProjection;
}): React.ReactElement {
  return (
    <StatusFlags
      badges={[
        {
          show: projection.destroyed,
          label: 'Destroyed',
          variant: 'red',
        },
        {
          show: projection.shutdown !== null && projection.shutdown,
          label: 'Shutdown',
          variant: 'slate',
        },
        {
          show: projection.prone,
          label: 'Prone',
          variant: 'yellow',
        },
      ]}
    />
  );
}

export function TargetView({
  projection,
  smallUnit,
  statusLines = [],
  shockSigns,
}: {
  readonly projection: TargetProjection;
  /** A platoon's or squad's troopers, shown to exact intel only. */
  readonly smallUnit?: React.ReactNode;
  /** Who it swarms or is swarmed by; the board shows both, at any intel. */
  readonly statusLines?: readonly string[];
  /** What a taser still does to it, if the viewer may know. */
  readonly shockSigns?: React.ReactNode;
}): React.ReactElement {
  const loss = !!useBattleSurface()?.finished && projection.destroyed;
  return (
    <div
      className="flex flex-col gap-2 p-3"
      data-testid="inspector-target"
      data-loss={loss || undefined}
    >
      <TargetHeader projection={projection} loss={loss} />
      {shockSigns}
      <DamageBandRow projection={projection} smallUnit={!!smallUnit} />
      {smallUnit ? (
        projection.isExact && smallUnit
      ) : (
        <TargetExactFields projection={projection} />
      )}
      {!loss && <TargetStatusFlags projection={projection} />}
      {statusLines.length > 0 && (
        <p className="text-xs font-medium" data-testid="inspector-swarm">
          {statusLines.join(' · ')}
        </p>
      )}
    </div>
  );
}

export function RedactedView(): React.ReactElement {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 p-6 text-center"
      data-testid="inspector-redacted"
      aria-label="Unknown contact — no intelligence available"
    >
      <div className="text-text-theme-muted text-sm font-medium">
        Unknown Contact
      </div>
      <div className="text-text-theme-secondary text-xs">
        No intelligence available
      </div>
    </div>
  );
}
