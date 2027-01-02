/**
 * Keyboard equivalent of hover and click on a raised hex, on the Tabletop and
 * in the 3D view that covers it. Arrow keys belong here only when the map has
 * focus. WASD remains available for camera pan.
 */
import React, { useState } from 'react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { Facing } from '@/types/gameplay';
import { isOnBoard } from '@/utils/gameplay/boardShape';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { unitsKnownAt } from './hexStack';
import {
  overlayHexPath,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { cameraPlace, standsOnPoint } from './projection';

const ORIGIN = { q: 0, r: 0 };
type CursorActions = Pick<
  HexMapDisplayProps,
  'onTokenClick' | 'onHexClick' | 'onMapMenu'
>;

/** The camera the arrows follow. */
export interface ICursorView {
  readonly step: number;
  /** Brings a hex the cursor went to into the picture. */
  readonly reveal: (hex: IHexCoordinate) => void;
}

/** What a view that covers the Tabletop needs to take the same keys. */
export interface IBoardCursor {
  readonly help: (step: number) => string;
  /** Answers whether the key was the cursor's. */
  readonly press: (event: React.KeyboardEvent, view: ICursorView) => boolean;
  readonly reset: () => void;
}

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

function CursorMark({
  hex,
}: {
  readonly hex: IHexCoordinate;
}): React.ReactElement {
  return (
    <path
      data-testid="tabletop-keyboard-cursor"
      d={overlayHexPath(useOverlayTabletopProjection(), hex)}
      fill="none"
      stroke="var(--tactical-primary)"
      strokeWidth={4}
      vectorEffect="non-scaling-stroke"
      paintOrder="stroke"
      pointerEvents="none"
      aria-hidden="true"
    />
  );
}

interface ITabletopCursor extends IBoardCursor {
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
  actions: CursorActions & Pick<HexMapDisplayProps, 'size'>,
  /** Another view covers the map, whatever projection this one is left in. */
  covered: boolean,
): ITabletopCursor {
  const [hex, setHex] = useState<IHexCoordinate | null>(null);
  /** The unit Enter chose last, so the next Enter takes its neighbour. */
  const [picked, setPicked] = useState<string | null>(null);
  const projection = interaction.tabletop;
  const contains = (at: IHexCoordinate) =>
    covered ? isOnBoard(actions.size, at) : projection?.contains(at) === true;
  const active = hex && contains(hex) ? hex : null;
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
  const press = (
    event: React.KeyboardEvent,
    { step, reveal }: ICursorView,
  ): boolean => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.target !== event.currentTarget
    )
      return false;
    const initial =
      viewerKnownTokenPosition(selectedToken ?? undefined) ?? ORIGIN;
    const from = active ?? initial;
    const direction = directionFor(event, from, step);
    if (direction !== null) {
      event.preventDefault();
      event.stopPropagation();
      const next = hexNeighbors(from)[(direction - step + 6) % 6];
      const dest = contains(next) ? next : from;
      setHex(dest);
      setPicked(null);
      handleHexHover(dest);
      reveal(dest);
      return true;
    }
    if (active && event.key === 'Enter') {
      const selectUnit = unit && !event.shiftKey && actions.onTokenClick;
      // The keys of the map take it where nothing can be chosen.
      if (!selectUnit && !actions.onHexClick) return true;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return true;
      if (unit && selectUnit) {
        setPicked(unit.unitId);
        handleTokenClick(unit.unitId);
      } else handleHexClick(active);
      return true;
    }
    if (active && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      reset();
      return true;
    }
    return false;
  };
  // Only scroll when the cursor leaves the visible padded frame.
  const reveal = (dest: IHexCoordinate) => {
    const { pan, zoom, viewportSize, viewBox } = interaction;
    if (!viewportSize || !projection) return;
    const at = projection.screen(dest);
    const k = Math.min(
      viewportSize.width / viewBox.width,
      viewportSize.height / viewBox.height,
    );
    if (
      Math.abs((at.x * zoom + pan.x) * k) > viewportSize.width / 2 - 64 ||
      Math.abs((at.y * zoom + pan.y) * k) > viewportSize.height / 2 - 56
    )
      interaction.centerOn(dest, { animate: false, bumpLowZoom: false });
  };
  const handleKeyDown = (event: React.KeyboardEvent<SVGSVGElement>) => {
    if (!projection || !press(event, { step: projection.rotationStep, reveal }))
      interaction.handleKeyDown(event);
  };
  const key = active && coordToKey(active);
  return {
    help: (step) => cursorHelp(actions, step),
    press,
    reset,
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
    mark: active && <CursorMark hex={active} />,
    announcement: key
      ? `Hex ${key}. Elevation ${terrainLookup.get(key)?.elevation ?? 0}.${unitLabel ? ' ' + unitLabel : ''}`
      : '',
  };
}
