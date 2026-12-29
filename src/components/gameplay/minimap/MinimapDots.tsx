import React, { useMemo } from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { UnitFogStatus } from '@/types/gameplay';

import { hexToPixel } from '@/constants/hexMap';
import { GameSide, TokenUnitType } from '@/types/gameplay';

import { useBattleSides, useBattleViewer } from '../battleSidesContext';
import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '../fogVisibility';
import { generateHexesInRadius, hexPath } from '../HexMapDisplay/renderHelpers';
import { sideLook, sideName } from '../sideLook';
import { SideSymbol } from '../SideSymbol';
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
  player: sideLook(GameSide.Player, null).ink,
  opponent: sideLook(GameSide.Opponent, null).ink,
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

/** A contact the viewer no longer sees is named only by its side. */
const CONTACT_NAME = 'Contact';

function dotName(dot: MinimapDotModel, sides: readonly GameSide[]): string {
  const contact = dot.fogStatus !== 'visible' ? ' (last known)' : '';
  return `${dot.name} — ${sideName(dot.side, sides)}${contact}`;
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

export function MinimapDots({ dots }: MinimapDotsProps): React.ReactElement {
  const sides = useBattleSides();
  const viewer = useBattleViewer();
  return (
    <g data-testid="minimap-dots">
      {dots.map((dot) => {
        // A contact the viewer no longer sees reads as a hollow ring, so
        // the locator never implies a live position it does not know.
        const hollow = dot.fogStatus !== 'visible';
        const { ink: color, tone } = sideLook(dot.side, viewer);
        return (
          <SideSymbol
            key={dot.unitId}
            tone={hollow ? 'contact' : tone}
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
            aria-label={dotName(dot, sides)}
            style={{ cursor: 'pointer' }}
          />
        );
      })}
    </g>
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
