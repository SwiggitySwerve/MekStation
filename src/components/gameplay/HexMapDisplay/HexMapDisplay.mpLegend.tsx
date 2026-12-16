import React from 'react';

import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from './HexMapDisplay.types';

import { formatMovementModeLabel } from './HexCell.labels';

interface MapMovementPointLegendProps extends MapMovementPointLegendState {
  readonly onMovementModeSelect?: (mode: MapMovementKind) => void;
}

interface MovementLegendKindConfig {
  readonly kind: MapMovementKind;
  readonly label: string;
  readonly nonColorEncoding?: string;
  readonly nonColorEncodingLabel?: string;
  readonly swatchClassName: string;
}

interface MovementLegendButtonProps {
  readonly active: MapMovementKind;
  readonly config: MovementLegendKindConfig;
  readonly jumpAvailable: boolean;
  readonly movementModeLabel?: string;
  readonly mp?: number;
  readonly onMovementModeSelect?: (mode: MapMovementKind) => void;
}

const MOVEMENT_LEGEND_KINDS: readonly MovementLegendKindConfig[] = [
  { kind: 'walk', label: 'Walk', swatchClassName: 'bg-cyan-400' },
  {
    kind: 'run',
    label: 'Run',
    nonColorEncoding: 'dashed-border',
    nonColorEncodingLabel: 'dashed border for run-only tiles',
    swatchClassName: 'bg-yellow-500',
  },
  {
    kind: 'jump',
    label: 'Jump',
    nonColorEncoding: 'diagonal-hatch',
    nonColorEncodingLabel: 'diagonal hatch',
    swatchClassName: 'bg-red-500',
  },
];

function movementLegendDisabledReason(
  kind: MapMovementKind,
  jumpAvailable: boolean,
): string | undefined {
  return kind === 'jump' && !jumpAvailable ? 'No jump capability' : undefined;
}

function movementLegendStateLabel({
  disabledReason,
  isActive,
  label,
  movementModeLabel,
  nonColorEncodingLabel,
  mp,
}: {
  readonly disabledReason?: string;
  readonly isActive: boolean;
  readonly label: string;
  readonly movementModeLabel?: string;
  readonly nonColorEncodingLabel?: string;
  readonly mp?: number;
}): string {
  const stateParts = [
    `${label} movement range`,
    isActive ? 'active' : 'inactive',
  ];
  if (mp !== undefined) stateParts.push(`${mp} MP`);
  if (movementModeLabel) stateParts.push(`motive ${movementModeLabel}`);
  if (nonColorEncodingLabel) {
    stateParts.push(`non-color encoding ${nonColorEncodingLabel}`);
  }
  if (disabledReason) stateParts.push(`disabled: ${disabledReason}`);
  return stateParts.join('; ');
}

function MovementLegendButton({
  active,
  config,
  jumpAvailable,
  movementModeLabel,
  mp,
  onMovementModeSelect,
}: MovementLegendButtonProps): React.ReactElement {
  const { kind, label, swatchClassName } = config;
  const isActive = active === kind;
  const disabledReason = movementLegendDisabledReason(kind, jumpAvailable);
  const isSelectable =
    Boolean(onMovementModeSelect) && !isActive && !disabledReason;
  const stateLabel = movementLegendStateLabel({
    disabledReason,
    isActive,
    label,
    movementModeLabel,
    nonColorEncodingLabel: config.nonColorEncodingLabel,
    mp,
  });

  return (
    <button
      type="button"
      className={`pointer-events-auto flex items-center gap-2 rounded px-1 py-0.5 ${
        isActive ? 'ring-border-theme font-semibold ring-1' : 'opacity-70'
      } ${disabledReason ? 'opacity-40' : ''}`}
      data-testid={`mp-legend-${kind}`}
      data-active={isActive ? 'true' : undefined}
      data-disabled={disabledReason ? 'true' : undefined}
      data-disabled-reason={disabledReason}
      data-non-color-encoding={config.nonColorEncoding}
      data-selectable={isSelectable ? 'true' : undefined}
      data-mp={mp}
      aria-pressed={isActive}
      aria-disabled={!isSelectable}
      aria-label={stateLabel}
      tabIndex={isSelectable ? 0 : -1}
      title={disabledReason}
      onClick={() => {
        if (isSelectable) onMovementModeSelect?.(kind);
      }}
    >
      <span className={`inline-block h-3 w-3 rounded-sm ${swatchClassName}`} />
      <span>{mp === undefined ? label : `${label} ${mp}MP`}</span>
    </button>
  );
}

function movementKeyLabel({
  disabledReason,
  label,
  movementModeLabel,
  nonColorEncodingLabel,
  mp,
}: {
  readonly disabledReason?: string;
  readonly label: string;
  readonly movementModeLabel?: string;
  readonly nonColorEncodingLabel?: string;
  readonly mp?: number;
}): string {
  const parts = [`${label} movement range`];
  if (mp !== undefined) parts.push(`${mp} MP`);
  if (movementModeLabel) parts.push(`motive ${movementModeLabel}`);
  if (nonColorEncodingLabel) {
    parts.push(`non-color encoding ${nonColorEncodingLabel}`);
  }
  if (disabledReason) parts.push(`unavailable: ${disabledReason}`);
  return parts.join('; ');
}

/**
 * Passive colour key shown while another control (the movement composer) owns
 * the movement choice: no pressed, current or selectable state, and it never
 * takes pointer input so it cannot cover map controls.
 */
function MapMovementKey({
  jumpAvailable,
  movementMode,
  movementModeLabel,
  mpByKind,
}: {
  readonly jumpAvailable: boolean;
  readonly movementMode?: string;
  readonly movementModeLabel?: string;
  readonly mpByKind: Record<MapMovementKind, number | undefined>;
}): React.ReactElement {
  return (
    <div
      className="bg-surface-base/80 text-text-theme-secondary pointer-events-none absolute bottom-20 left-2 flex max-w-[calc(100%-12rem)] flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-[11px] leading-tight shadow lg:bottom-2 lg:max-w-none"
      data-testid="mp-legend"
      data-legend-presentation="key"
      data-non-color-encodings="blocked:cross-hatch|run:dashed-border|jump:diagonal-hatch"
      data-movement-mode={movementMode}
      data-walk-mp={mpByKind.walk}
      data-run-mp={mpByKind.run}
      data-jump-mp={mpByKind.jump}
      role="group"
      aria-label="Movement range key"
    >
      {MOVEMENT_LEGEND_KINDS.map(
        ({
          kind,
          label,
          nonColorEncoding,
          nonColorEncodingLabel,
          swatchClassName,
        }) => {
          const mp = mpByKind[kind];
          const disabledReason = movementLegendDisabledReason(
            kind,
            jumpAvailable,
          );
          return (
            <span
              key={kind}
              className={`flex items-center gap-1 ${disabledReason ? 'opacity-40' : ''}`}
              data-testid={`mp-legend-${kind}`}
              data-disabled={disabledReason ? 'true' : undefined}
              data-disabled-reason={disabledReason}
              data-non-color-encoding={nonColorEncoding}
              data-mp={mp}
              aria-label={movementKeyLabel({
                disabledReason,
                label,
                movementModeLabel,
                nonColorEncodingLabel,
                mp,
              })}
              title={disabledReason}
            >
              <span
                aria-hidden="true"
                className={`inline-block h-2.5 w-2.5 rounded-sm ${swatchClassName}`}
              />
              <span aria-hidden="true">
                {mp === undefined ? label : `${label} ${mp}`}
              </span>
            </span>
          );
        },
      )}
      <span
        className="flex items-center gap-1"
        data-testid="mp-legend-blocked"
        data-non-color-encoding="cross-hatch"
        aria-label="Blocked movement projection; non-color encoding cross-hatch and blocked marker"
      >
        <span
          aria-hidden="true"
          className="border-border-theme bg-surface-raised inline-block h-2.5 w-2.5 rounded-sm border"
        />
        <span aria-hidden="true">Blocked</span>
      </span>
    </div>
  );
}

export function MapMovementPointLegend({
  active,
  jumpAvailable,
  keyOnly = false,
  movementMode,
  walkMP,
  runMP,
  jumpMP,
  onMovementModeSelect,
}: MapMovementPointLegendProps): React.ReactElement {
  const movementModeLabel = movementMode
    ? formatMovementModeLabel(movementMode)
    : undefined;
  const mpByKind = {
    walk: walkMP,
    run: runMP,
    jump: jumpMP,
  } satisfies Record<MapMovementKind, number | undefined>;

  if (keyOnly) {
    return (
      <MapMovementKey
        jumpAvailable={jumpAvailable}
        movementMode={movementMode}
        movementModeLabel={movementModeLabel}
        mpByKind={mpByKind}
      />
    );
  }

  return (
    <div
      className="bg-surface-base/90 pointer-events-none absolute bottom-4 left-4 flex flex-col gap-1 rounded p-2 text-xs shadow"
      data-testid="mp-legend"
      data-non-color-encodings="blocked:cross-hatch|run:dashed-border|jump:diagonal-hatch"
      data-movement-mode={movementMode}
      data-walk-mp={walkMP}
      data-run-mp={runMP}
      data-jump-mp={jumpMP}
    >
      {movementModeLabel && (
        <div
          className="bg-surface-base text-text-theme-primary pointer-events-auto rounded px-1 py-0.5 font-semibold"
          data-testid="mp-legend-motive"
          data-movement-mode={movementMode}
          aria-label={`Movement motive ${movementModeLabel}`}
          title={`Movement motive ${movementModeLabel}`}
        >
          Motive {movementModeLabel}
        </div>
      )}
      {MOVEMENT_LEGEND_KINDS.map((config) => (
        <MovementLegendButton
          key={config.kind}
          active={active}
          config={config}
          jumpAvailable={jumpAvailable}
          movementModeLabel={movementModeLabel}
          mp={mpByKind[config.kind]}
          onMovementModeSelect={onMovementModeSelect}
        />
      ))}
      <div
        className="text-text-theme-primary pointer-events-auto flex items-center gap-2 rounded px-1 py-0.5"
        data-testid="mp-legend-blocked"
        data-non-color-encoding="cross-hatch"
        aria-label="Blocked movement projection; non-color encoding cross-hatch and blocked marker"
      >
        <span className="border-border-theme bg-surface-raised inline-block h-3 w-3 rounded-sm border" />
        <span>Blocked</span>
      </div>
    </div>
  );
}
