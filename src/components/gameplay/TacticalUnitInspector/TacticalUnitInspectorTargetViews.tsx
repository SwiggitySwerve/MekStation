import React from 'react';

import type { TargetProjection } from './TacticalUnitInspectorViewPrimitives';

import {
  useBattleSurface,
  useMapSideLook,
} from '../compactBattle/BattleSurface';
import { BattleRow, BattleSection } from '../compactBattle/BattleWindow';
import { TARGET_BAND_LABEL } from './damageBandLabels';
import {
  ExactStatRows,
  InfoRow,
  inspectorIdentity,
  StatusFlags,
} from './TacticalUnitInspectorViewPrimitives';

export { TARGET_BAND_LABEL };

const TARGET_BAND_COLOR: Record<string, string> = {
  pristine: 'text-tactical-success',
  'lightly-damaged': 'text-tactical-success',
  'moderately-damaged': 'text-tactical-primary',
  'heavily-damaged': 'text-tactical-opposing',
  crippled: 'text-tactical-danger',
};

function TargetHeader({
  projection,
}: {
  readonly projection: TargetProjection;
}): React.ReactElement {
  const { name, designation } = inspectorIdentity(projection);
  const look = useMapSideLook()(projection.unitId);
  return (
    <header>
      <span className="sr-only">Opposing unit:</span>
      <BattleRow className="flex-wrap">
        <div
          className={`mr-auto min-w-0 text-sm font-semibold ${look && look.tone !== 'side' ? look.textClass : 'text-tactical-text-strong'}`}
          data-testid="inspector-unit-name"
        >
          {/* Extra side pigments are for marks. Keep the words legible on paper too. */}
          {look?.tone === 'side' && (
            <span
              aria-hidden="true"
              className={`mr-1 inline-block size-2 ${look.varClass} ${look.markClass}`}
            />
          )}
          {name}
        </div>
        <StatusFlags projection={projection} />
        {!projection.destroyed && !projection.isExact && (
          <div className="text-tactical-text-secondary text-xs italic">
            Rough intel
          </div>
        )}
      </BattleRow>
      {designation && (
        <div
          className="text-tactical-text-secondary px-2 pb-1 text-xs"
          data-testid="inspector-chassis"
        >
          {designation}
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
      valueClassName={`font-normal ${TARGET_BAND_COLOR[projection.damageBand] ?? 'text-text-theme-primary'}`}
    >
      {TARGET_BAND_LABEL[projection.damageBand] ?? projection.damageBand}
    </InfoRow>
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
    <div data-testid="inspector-target" data-loss={loss || undefined}>
      <BattleSection>
        <TargetHeader projection={projection} />
      </BattleSection>
      {/* A wreck can retain most of its armor. Keep exact counts, but its
          condition is Destroyed regardless of the remaining armor band. */}
      {(!projection.destroyed || projection.isExact) && (
        <BattleSection className="flex min-h-7 flex-col justify-center gap-2 px-2 py-1">
          {!projection.destroyed && (
            <>
              {shockSigns}
              <DamageBandRow projection={projection} smallUnit={!!smallUnit} />
            </>
          )}
          {projection.isExact &&
            (smallUnit || <ExactStatRows projection={projection} />)}
          {!projection.destroyed && statusLines.length > 0 && (
            <p className="text-xs font-normal" data-testid="inspector-swarm">
              {statusLines.join(' · ')}
            </p>
          )}
        </BattleSection>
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
      <div className="text-text-theme-muted text-sm font-normal">
        Unknown Contact
      </div>
      <div className="text-text-theme-secondary text-xs">
        No intelligence available
      </div>
    </div>
  );
}
