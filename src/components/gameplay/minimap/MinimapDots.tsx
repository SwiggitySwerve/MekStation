import React, { useMemo } from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { UnitFogStatus } from '@/types/gameplay';

import { hexToPixel } from '@/constants/hexMap';
import { GameSide, TokenUnitType } from '@/types/gameplay';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '../fogVisibility';
import { generateHexesInRadius, hexPath } from '../HexMapDisplay/renderHelpers';
import {
  type IWorldBounds,
  minimapFrameSize,
  type MinimapSize,
  worldToMinimapPixel,
} from './minimapGeometry';

/**
 * Locator palette: dark steel ground, pale ink, team-coded contacts. Each
 * entry is a tactical HUD token (globals.css), so skins and print restyle
 * the minimap with the rest of the HUD.
 */
export const MINIMAP_COLORS = {
  ink: 'var(--tactical-surface)',
  board: 'var(--tactical-surface-raised)',
  boardEdge: 'var(--tactical-border)',
  player: 'var(--tactical-allied)',
  opponent: 'var(--tactical-opposing)',
  neutral: 'var(--tactical-text-muted)',
  selected: 'var(--tactical-primary)',
  viewport: 'var(--tactical-primary)',
} as const;

export interface MinimapDotModel {
  readonly unitId: string;
  readonly name: string;
  readonly side: GameSide;
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly isSelected: boolean | undefined;
  readonly fogStatus: UnitFogStatus;
}

interface MinimapDotsProps {
  readonly dots: readonly MinimapDotModel[];
  readonly onHoverUnit?: (unitId: string | null) => void;
}

interface MinimapTooltipProps {
  readonly dots: readonly MinimapDotModel[];
  readonly hoveredUnitId: string | null;
}

function dotRadiusForUnitType(unitType: TokenUnitType | undefined): number {
  switch (unitType) {
    case TokenUnitType.Vehicle:
      return 4.5;
    case TokenUnitType.Aerospace:
      return 5;
    case TokenUnitType.BattleArmor:
      return 2.5;
    case TokenUnitType.Infantry:
      return 2;
    case TokenUnitType.ProtoMech:
      return 3;
    case TokenUnitType.Mech:
    default:
      return 4;
  }
}

function dotColorForSide(side: GameSide): string {
  switch (side) {
    case GameSide.Player:
      return MINIMAP_COLORS.player;
    case GameSide.Opponent:
      return MINIMAP_COLORS.opponent;
    default:
      return MINIMAP_COLORS.neutral;
  }
}

function sideLabel(side: GameSide): string {
  switch (side) {
    case GameSide.Player:
      return 'Player';
    case GameSide.Opponent:
      return 'Opponent';
    default:
      return 'Neutral';
  }
}

/** A contact the viewer no longer sees is named only by its side. */
const CONTACT_NAME = 'Contact';

function tooltipText(dot: MinimapDotModel): string {
  const contact = dot.fogStatus !== 'visible' ? ' (last known)' : '';
  return `${dot.name} — ${sideLabel(dot.side)}${contact}`;
}

type MinimapPlacement = (hex: { readonly q: number; readonly r: number }) => {
  readonly x: number;
  readonly y: number;
};

const flatPlacement: MinimapPlacement = ({ q, r }) => hexToPixel(q, r);

/**
 * `place` maps a hex to the locator's world space: flat centres by default,
 * the shared projection's lifted screen centres under the tabletop camera.
 */
export function buildMinimapDots(
  tokens: readonly IUnitToken[],
  bounds: IWorldBounds,
  frame: MinimapSize = minimapFrameSize(bounds),
  place: MinimapPlacement = flatPlacement,
): MinimapDotModel[] {
  return tokens.flatMap((token): MinimapDotModel[] => {
    const position = viewerKnownTokenPosition(token);
    const visible = isTokenVisibleToViewer(token);
    if (!position || (visible && token.isDestroyed)) return [];
    const { x, y } = worldToMinimapPixel(place(position), bounds, frame);
    return [
      {
        unitId: token.unitId,
        name: visible ? token.name : CONTACT_NAME,
        side: token.side,
        cx: x,
        cy: y,
        r: dotRadiusForUnitType(visible ? token.unitType : undefined),
        isSelected: token.isSelected,
        fogStatus: visible ? 'visible' : (token.fogStatus ?? 'lastKnown'),
      },
    ];
  });
}

export function MinimapDots({
  dots,
  onHoverUnit,
}: MinimapDotsProps): React.ReactElement {
  return (
    <g data-testid="minimap-dots">
      {dots.map((dot) => {
        // A contact the viewer no longer sees reads as a hollow ring, so
        // the locator never implies a live position it does not know.
        const hollow = dot.fogStatus !== 'visible';
        const color = dotColorForSide(dot.side);
        return (
          <circle
            key={dot.unitId}
            cx={dot.cx}
            cy={dot.cy}
            r={dot.r}
            fill={hollow ? 'none' : color}
            stroke={
              dot.isSelected
                ? MINIMAP_COLORS.selected
                : hollow
                  ? color
                  : MINIMAP_COLORS.ink
            }
            strokeWidth={dot.isSelected ? 1.75 : hollow ? 1.25 : 0.75}
            strokeDasharray={hollow ? '2 1.5' : undefined}
            data-testid={`minimap-dot-${dot.unitId}`}
            data-fog-status={dot.fogStatus}
            data-side={dot.side}
            aria-label={!onHoverUnit ? tooltipText(dot) : undefined}
            onMouseEnter={() => onHoverUnit?.(dot.unitId)}
            onMouseLeave={() => onHoverUnit?.(null)}
            style={{ cursor: 'pointer' }}
          >
            {onHoverUnit && <title>{tooltipText(dot)}</title>}
          </circle>
        );
      })}
    </g>
  );
}

export function MinimapTooltip({
  dots,
  hoveredUnitId,
}: MinimapTooltipProps): React.ReactElement | null {
  const dot = dots.find((item) => item.unitId === hoveredUnitId);
  if (!dot) return null;

  return (
    <div
      className="border-tactical-border bg-tactical-surface/95 text-tactical-text pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded border px-1.5 py-0.5 text-[10px] font-medium shadow"
      data-testid="minimap-tooltip"
      role="tooltip"
    >
      {tooltipText(dot)}
    </div>
  );
}

/**
 * The board's real silhouette: every cell of the radius board as one
 * path in world units, scaled into the frame. Drawn twice so the first
 * pass's wide stroke survives only along the outer edge (the second pass
 * covers the inner seams), giving a crisp board outline.
 */
export function MinimapBoard({
  radius,
  bounds,
  frame,
}: {
  readonly radius: number;
  readonly bounds: IWorldBounds;
  readonly frame: { readonly width: number; readonly height: number };
}): React.ReactElement {
  const { d, hexCount } = useMemo(() => {
    const hexes = generateHexesInRadius(radius);
    return {
      d: hexes
        .map(({ q, r }) => {
          const { x, y } = hexToPixel(q, r);
          return hexPath(x, y);
        })
        .join(''),
      hexCount: hexes.length,
    };
  }, [radius]);
  const scale = frame.width / bounds.width;
  const transform = `scale(${scale}) translate(${-bounds.minX} ${-bounds.minY})`;
  return (
    <g transform={transform} data-testid="minimap-backdrop">
      <path
        d={d}
        fill={MINIMAP_COLORS.boardEdge}
        stroke={MINIMAP_COLORS.boardEdge}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill={MINIMAP_COLORS.board}
        stroke={MINIMAP_COLORS.board}
        strokeWidth={0.75}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        data-testid="minimap-board"
        data-hex-count={hexCount}
        data-world-width={bounds.width}
      />
    </g>
  );
}
