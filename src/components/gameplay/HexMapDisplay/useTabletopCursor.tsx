/**
 * Keyboard equivalent of hover and click on a raised hex. Arrow keys belong
 * here only when the map has focus. WASD remains available for camera pan.
 */
import React, { useState } from 'react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { Facing } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { unitsKnownAt } from './hexStack';
import { cameraPlace, standsOnPoint } from './projection';
import { hexPath } from './renderHelpers';

const ORIGIN = { q: 0, r: 0 };
type CursorActions = Pick<
  HexMapDisplayProps,
  'onTokenClick' | 'onHexClick' | 'onMapMenu'
>;

function cursorHelp(
  { onTokenClick, onHexClick, onMapMenu }: CursorActions,
  step: number,
): string {
  const actions =
    onTokenClick && onHexClick
      ? 'Enter selects a unit or hex, and the next unit in a shared hex. Shift plus Enter selects the ground.'
      : onTokenClick
        ? 'Enter selects a unit, and the next one in a shared hex.'
        : onHexClick
          ? 'Enter selects a hex.'
          : '';
  return [
    standsOnPoint(step)
      ? 'Arrow keys explore hexes.'
      : 'Arrow keys explore hexes. Left and right move diagonally up. Hold Shift for down.',
    actions,
    onMapMenu ? 'Shift plus F10 or the Menu key opens the orders menu.' : '',
    'Escape clears the cursor. Q and E rotate the view.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Where an arrow key leads from a hex, in turns of 60 degrees from up. */
function directionFor(
  event: React.KeyboardEvent,
  from: IHexCoordinate,
  step: number,
): number | null {
  if (standsOnPoint(step)) {
    // No neighbour lies straight above a hex on its point. Up and down lean to
    // the other side on every other row, so they keep to one column.
    const odd = Math.round(cameraPlace(from, step).depth / Math.sqrt(3)) & 1;
    switch (event.key) {
      case 'ArrowUp':
        return odd ? 5.5 : 0.5;
      case 'ArrowDown':
        return odd ? 3.5 : 2.5;
      case 'ArrowLeft':
        return 4.5;
      case 'ArrowRight':
        return 1.5;
      default:
        return null;
    }
  }
  switch (event.key) {
    case 'ArrowUp':
      return Facing.North;
    case 'ArrowDown':
      return Facing.South;
    case 'ArrowLeft':
      return event.shiftKey ? Facing.Southwest : Facing.Northwest;
    case 'ArrowRight':
      return event.shiftKey ? Facing.Southeast : Facing.Northeast;
    default:
      return null;
  }
}

interface ITabletopCursor {
  readonly gridProps: {
    readonly 'aria-description': string | undefined;
    readonly onKeyDown: React.KeyboardEventHandler<SVGSVGElement>;
    readonly onBlur: React.FocusEventHandler<SVGSVGElement>;
    readonly onPointerDownCapture: () => void;
  };
  /** The cursor, else the hex the selected unit is known at. */
  readonly hex: IHexCoordinate | null;
  readonly mark: React.ReactNode;
  readonly announcement: string;
}

export function useTabletopCursor(
  {
    interaction,
    selectedToken,
    tokens,
    terrainLookup,
    handleTokenClick,
    handleHexClick,
    handleHexHover,
  }: HexMapDisplayState,
  actions: CursorActions,
): ITabletopCursor {
  const [hex, setHex] = useState<IHexCoordinate | null>(null);
  /** The unit Enter chose last, so the next Enter takes its neighbour. */
  const [picked, setPicked] = useState<string | null>(null);
  const projection = interaction.tabletop;
  const active = projection && hex && projection.contains(hex) ? hex : null;
  const units = active ? unitsKnownAt(tokens, active) : [];
  const nameOf = (unit: IUnitToken) =>
    isTokenVisibleToViewer(unit) ? unit.name : 'Unknown contact';
  const chosen = units.findIndex(({ unitId }) => unitId === picked);
  const unit = units[(chosen + 1) % units.length];
  const unitLabel = [
    units.length > 1 ? `${units.length} units: ` : '',
    units.map(nameOf).join(', '),
    units.length > 1 && chosen >= 0
      ? `. ${nameOf(units[chosen]!)} selected`
      : '',
  ].join('');
  const reset = () => {
    if (hex) {
      setHex(null);
      setPicked(null);
      handleHexHover(null);
    }
  };
  const handleKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (
      !projection ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.target !== event.currentTarget
    ) {
      interaction.handleKeyDown(event);
      return;
    }
    const initial =
      viewerKnownTokenPosition(selectedToken ?? undefined) ?? ORIGIN;
    const from = active ?? initial;
    const direction = directionFor(event, from, projection.rotationStep);
    if (direction !== null) {
      event.preventDefault();
      event.stopPropagation();
      const next =
        hexNeighbors(from)[(direction - projection.rotationStep + 6) % 6];
      const dest = projection.contains(next) ? next : from;
      setHex(dest);
      setPicked(null);
      handleHexHover(dest);
      // Only scroll when the cursor leaves the visible padded frame.
      const { pan, zoom, viewportSize, viewBox } = interaction;
      if (viewportSize) {
        const at = projection.screen(dest);
        const k = Math.min(
          viewportSize.width / viewBox.width,
          viewportSize.height / viewBox.height,
        );
        if (
          Math.abs((at.x * zoom + pan.x) * k) > viewportSize.width / 2 - 64 ||
          Math.abs((at.y * zoom + pan.y) * k) > viewportSize.height / 2 - 56
        ) {
          interaction.centerOn(dest, { animate: false, bumpLowZoom: false });
        }
      }
    } else if (active && event.key === 'Enter') {
      const selectUnit = unit && !event.shiftKey && actions.onTokenClick;
      if (!selectUnit && !actions.onHexClick) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      if (unit && selectUnit) {
        setPicked(unit.unitId);
        handleTokenClick(unit.unitId);
      } else handleHexClick(active);
    } else if (active && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      reset();
    } else interaction.handleKeyDown(event);
  };
  const center = active && projection?.center(active);
  const key = active && coordToKey(active);
  return {
    gridProps: {
      'aria-description': projection
        ? cursorHelp(actions, projection.rotationStep)
        : undefined,
      onKeyDown: handleKeyDown,
      // The orders menu returns to the cursor it was opened from.
      onBlur: (event) => {
        if (!event.relatedTarget?.closest('[data-map-menu]')) reset();
      },
      onPointerDownCapture: reset,
    },
    hex: active ?? viewerKnownTokenPosition(selectedToken ?? undefined),
    mark: center && (
      <path
        data-testid="tabletop-keyboard-cursor"
        d={hexPath(center.x, center.y)}
        fill="none"
        stroke="var(--tactical-primary)"
        strokeWidth={4}
        vectorEffect="non-scaling-stroke"
        paintOrder="stroke"
        pointerEvents="none"
        aria-hidden="true"
      />
    ),
    announcement: key
      ? `Hex ${key}. Elevation ${terrainLookup.get(key)?.elevation ?? 0}.${unitLabel ? ' ' + unitLabel : ''}`
      : '',
  };
}
