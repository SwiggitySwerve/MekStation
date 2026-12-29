import React from 'react';

import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';

import { HEX_COLORS } from '@/constants/hexMap';

import { battleWindowClass } from '../compactBattle/BattleWindow';
import { GAIT_CHEVRONS } from '../turnSequence/movementTraceModel';
import { formatMovementModeTitleLabel } from './HexCell.movementOptionSummaries';
import {
  BLOCKED_TILE,
  bandEdgeFor,
  EvasionKeyItem,
  INK,
  RouteKeyItem,
  TileGlyph,
  ZoneSwatch,
  type ILegendTile,
} from './HexMapDisplay.mpLegendGlyphs';

interface MapMovementPointLegendProps extends MapMovementPointLegendState {
  readonly onMovementModeSelect?: (mode: MapMovementKind) => void;
  /** The map's paint key, folded into this panel instead of a second one. */
  readonly paintKey?: React.ReactNode;
  /** Shown inside the map key, which has the panel and the button. */
  readonly inMapKey?: boolean;
  /** What the board paints now, so each gait's one line shows its mark. */
  readonly mapMarks?: IMapMovementMarks;
}

export interface IMapMovementMarks {
  /** The letters of the prices standing in hexes, such as W or R. */
  readonly prices: Partial<Record<MapMovementKind, string>>;
  /** The gaits whose zone is painted. */
  readonly zones: readonly ('walk' | 'run')[];
  /** A +N mark stands on the map, and the key lists it. */
  readonly threshold: boolean;
}

interface MovementLegendKindConfig extends ILegendTile {
  readonly kind: MapMovementKind;
  readonly label: string;
  readonly nonColorEncoding?: string;
  readonly nonColorEncodingLabel?: string;
}

const NON_COLOR_ENCODINGS =
  'blocked:cross-hatch|run:dashed-border|jump:diagonal-hatch';
const BLOCKED_LABEL =
  'Blocked movement projection; non-color encoding cross-hatch and blocked marker';

const MOVEMENT_LEGEND_KINDS: readonly MovementLegendKindConfig[] = [
  {
    kind: 'walk',
    label: 'Walk',
    fill: HEX_COLORS.movementRangeWalk,
    edge: { colour: HEX_COLORS.movementBandWalkEdge, dashed: false },
    chevrons: GAIT_CHEVRONS.walk,
  },
  {
    kind: 'run',
    label: 'Run',
    fill: HEX_COLORS.movementRangeRun,
    edge: { colour: HEX_COLORS.movementBandRunEdge, dashed: true },
    chevrons: GAIT_CHEVRONS.run,
    nonColorEncoding: 'dashed-border',
    nonColorEncodingLabel: 'dashed border for run-only tiles',
  },
  {
    kind: 'jump',
    label: 'Jump',
    fill: HEX_COLORS.movementRangeJump,
    chevrons: GAIT_CHEVRONS.jump,
    hatch: { colour: INK, paths: ['M0 11L5 1', 'M5 11L10 1', 'M10 11L15 1'] },
    nonColorEncoding: 'diagonal-hatch',
    nonColorEncodingLabel: 'diagonal hatch',
  },
];

function movementLegendDisabledReason(
  kind: MapMovementKind,
  jumpAvailable: boolean,
): string | undefined {
  return kind === 'jump' && !jumpAvailable ? 'No jump capability' : undefined;
}

/** Interactive buttons report active state ("disabled: …"); the passive key
 * has none ("unavailable: …"). */
function movementLegendLabel(
  config: MovementLegendKindConfig,
  {
    disabledReason,
    isActive,
    movementModeLabel,
    mp,
  }: {
    readonly disabledReason?: string;
    readonly isActive?: boolean;
    readonly movementModeLabel?: string;
    readonly mp?: number;
  },
): string {
  const parts = [`${config.label} movement range`];
  if (isActive !== undefined) parts.push(isActive ? 'active' : 'inactive');
  if (mp !== undefined) parts.push(`${mp} MP`);
  if (movementModeLabel) parts.push(`motive ${movementModeLabel}`);
  if (config.nonColorEncodingLabel) {
    parts.push(`non-color encoding ${config.nonColorEncodingLabel}`);
  }
  if (disabledReason) {
    parts.push(
      `${isActive === undefined ? 'unavailable' : 'disabled'}: ${disabledReason}`,
    );
  }
  return parts.join('; ');
}

function MovementLegendButton({
  active,
  config,
  jumpAvailable,
  movementModeLabel,
  mp,
  onMovementModeSelect,
}: {
  readonly active: MapMovementKind;
  readonly config: MovementLegendKindConfig;
  readonly jumpAvailable: boolean;
  readonly movementModeLabel?: string;
  readonly mp?: number;
  readonly onMovementModeSelect?: (mode: MapMovementKind) => void;
}): React.ReactElement {
  const { kind, label } = config;
  const isActive = active === kind;
  const disabledReason = movementLegendDisabledReason(kind, jumpAvailable);
  const isSelectable =
    Boolean(onMovementModeSelect) && !isActive && !disabledReason;

  return (
    <button
      type="button"
      className={`rounded-tag pointer-events-auto flex items-center gap-2 px-1 py-0.5 ${
        isActive ? 'ring-edge-box font-semibold ring-1' : 'opacity-70'
      } ${disabledReason ? 'opacity-40' : ''}`}
      data-testid={`mp-legend-${kind}`}
      data-active={isActive ? 'true' : undefined}
      data-disabled={disabledReason ? 'true' : undefined}
      data-disabled-reason={disabledReason}
      data-non-color-encoding={config.nonColorEncoding}
      data-band-edge={bandEdgeFor(config)}
      data-chevrons={config.chevrons}
      data-selectable={isSelectable ? 'true' : undefined}
      data-mp={mp}
      aria-pressed={isActive}
      aria-disabled={!isSelectable}
      aria-label={movementLegendLabel(config, {
        disabledReason,
        isActive,
        movementModeLabel,
        mp,
      })}
      tabIndex={isSelectable ? 0 : -1}
      title={disabledReason}
      onClick={() => {
        if (isSelectable) onMovementModeSelect?.(kind);
      }}
    >
      <TileGlyph tile={config} />
      <span>{mp === undefined ? label : `${label} ${mp}MP`}</span>
    </button>
  );
}

/**
 * Passive colour key shown while another control (the movement composer) owns
 * the movement choice: no pressed, current or selectable state, and it never
 * takes pointer input so it cannot cover map controls.
 */
function MapMovementKey({
  inMapKey,
  jumpAvailable,
  mapMarks,
  movementMode,
  movementModeLabel,
  mpByKind,
  paintKey,
}: Pick<MapMovementPointLegendProps, 'inMapKey' | 'mapMarks' | 'paintKey'> & {
  readonly jumpAvailable: boolean;
  readonly movementMode?: string;
  readonly movementModeLabel?: string;
  readonly mpByKind: Record<MapMovementKind, number | undefined>;
}): React.ReactElement {
  return (
    <div
      className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${
        inMapKey
          ? ''
          : `${battleWindowClass} text-tactical-text-strong pointer-events-none absolute bottom-20 left-2 max-w-[calc(100%-12rem)] px-2 py-1 text-xs leading-tight lg:bottom-2 lg:max-w-none`
      }`}
      data-testid="mp-legend"
      data-legend-presentation="key"
      data-non-color-encodings={NON_COLOR_ENCODINGS}
      data-movement-mode={movementMode}
      data-walk-mp={mpByKind.walk}
      data-run-mp={mpByKind.run}
      data-jump-mp={mpByKind.jump}
      role="group"
      aria-label="Movement range key"
    >
      {MOVEMENT_LEGEND_KINDS.map((config) => {
        const { kind, label } = config;
        const mp = mpByKind[kind];
        const disabledReason = movementLegendDisabledReason(
          kind,
          jumpAvailable,
        );
        const price = mapMarks?.prices[kind];
        const zone = mapMarks?.zones.find((painted) => painted === kind);
        return (
          <span
            key={kind}
            className={`flex items-center gap-1 ${disabledReason ? 'opacity-40' : ''}`}
            data-testid={`mp-legend-${kind}`}
            data-disabled={disabledReason ? 'true' : undefined}
            data-disabled-reason={disabledReason}
            data-non-color-encoding={config.nonColorEncoding}
            data-band-edge={bandEdgeFor(config)}
            data-chevrons={config.chevrons}
            data-mp={mp}
            aria-label={movementLegendLabel(config, {
              disabledReason,
              movementModeLabel,
              mp,
            })}
            title={disabledReason}
          >
            {zone ? (
              <ZoneSwatch zone={zone} chevrons={config.chevrons} />
            ) : (
              <TileGlyph tile={config} />
            )}
            {price && <b data-price="">{price}</b>}{' '}
            {/* Read out beside its letter; alone, the label above says it. */}
            <span aria-hidden={price ? undefined : true}>
              {mp === undefined ? label : `${label} ${mp}`}
            </span>
          </span>
        );
      })}
      <span
        className="flex items-center gap-1"
        data-testid="mp-legend-blocked"
        data-non-color-encoding="cross-hatch"
        aria-label={BLOCKED_LABEL}
      >
        <TileGlyph tile={BLOCKED_TILE} />
        <span aria-hidden="true">Blocked</span>
      </span>
      <EvasionKeyItem inMapKey={inMapKey} markListed={mapMarks?.threshold} />
      <RouteKeyItem inMapKey={inMapKey} />
      {paintKey}
    </div>
  );
}

export function MapMovementPointLegend({
  active,
  inMapKey,
  jumpAvailable,
  keyOnly = false,
  mapMarks,
  movementMode,
  walkMP,
  runMP,
  jumpMP,
  onMovementModeSelect,
  paintKey,
}: MapMovementPointLegendProps): React.ReactElement {
  const movementModeLabel = movementMode
    ? formatMovementModeTitleLabel(movementMode)
    : undefined;
  const mpByKind = {
    walk: walkMP,
    run: runMP,
    jump: jumpMP,
  } satisfies Record<MapMovementKind, number | undefined>;

  if (keyOnly) {
    return (
      <MapMovementKey
        inMapKey={inMapKey}
        jumpAvailable={jumpAvailable}
        mapMarks={mapMarks}
        movementMode={movementMode}
        movementModeLabel={movementModeLabel}
        mpByKind={mpByKind}
        paintKey={paintKey}
      />
    );
  }

  return (
    <div
      className={`${battleWindowClass} pointer-events-none absolute bottom-4 left-4 flex flex-col gap-1 p-2 text-xs`}
      data-testid="mp-legend"
      data-non-color-encodings={NON_COLOR_ENCODINGS}
      data-movement-mode={movementMode}
      data-walk-mp={walkMP}
      data-run-mp={runMP}
      data-jump-mp={jumpMP}
    >
      {movementModeLabel && (
        <div
          className="text-tactical-text-strong pointer-events-auto px-1 py-0.5 font-semibold"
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
        className="text-text-theme-primary rounded-tag pointer-events-auto flex items-center gap-2 px-1 py-0.5"
        data-testid="mp-legend-blocked"
        data-non-color-encoding="cross-hatch"
        aria-label={BLOCKED_LABEL}
      >
        <TileGlyph tile={BLOCKED_TILE} />
        <span>Blocked</span>
      </div>
      <div
        className="text-text-theme-secondary flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-xs leading-tight"
        data-testid="mp-legend-consequences"
      >
        <EvasionKeyItem />
        <RouteKeyItem />
      </div>
      {/* No width of its own: the panel stays as wide as its buttons. */}
      {paintKey && <div className="w-0 min-w-full">{paintKey}</div>}
    </div>
  );
}
