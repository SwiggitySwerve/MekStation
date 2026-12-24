/**
 * Opens the orders menu for a hex: right click, long press, or the Menu key
 * and Shift+F10 at the keyboard cursor. It only reports the hex, the unit the
 * viewer knows there and a screen point; the host decides what to offer.
 */
import { useEffect, useMemo, useRef } from 'react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { viewerKnownTokenPosition } from '@/components/gameplay/fogVisibility';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import { unitsKnownAt } from './hexStack';

export interface IMapMenuRequest {
  readonly hex: IHexCoordinate;
  /** The unit the viewer knows at the hex, a last-known contact included. */
  readonly unitId: string | null;
  /** Every unit the viewer knows there, when there is more than one. */
  readonly unitIds?: readonly string[];
  readonly x: number;
  readonly y: number;
}

/** Browsers open their own touch menu after about the same time. */
export const LONG_PRESS_MS = 500;
const LONG_PRESS_TRAVEL_PX = 10;

/** A live visible unit comes before a wreck or a contact on the same hex. */
export function knownUnitAt(
  tokens: readonly IUnitToken[],
  hex: IHexCoordinate,
): IUnitToken | null {
  return unitsKnownAt(tokens, hex)[0] ?? null;
}

/** The unit whose token or name is under the pointer. */
function unitIdOf(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return undefined;
  const named = target
    .closest('[data-testid="tabletop-label"]')
    ?.getAttribute('data-unit-id');
  return (
    named ??
    target
      .closest('[data-token-map-position]')
      ?.getAttribute('data-testid')
      ?.replace(/^unit-token-/, '')
  );
}

/** The hex under a map element: its cell, its unit or that unit's name. */
function hexOf(
  target: EventTarget | null,
  tokens: readonly IUnitToken[],
): IHexCoordinate | null {
  if (!(target instanceof Element)) return null;
  const label = target.closest('[data-testid="tabletop-label"]');
  const labelled =
    label &&
    tokens.find((t) => t.unitId === label.getAttribute('data-unit-id'));
  if (labelled) return viewerKnownTokenPosition(labelled);
  const key =
    target
      .closest('[data-token-map-position]')
      ?.getAttribute('data-token-map-position') ??
    target.closest('[data-hex]')?.getAttribute('data-hex');
  return key ? keyToCoord(key) : null;
}

type TriggerProps = Pick<
  React.HTMLAttributes<HTMLDivElement>,
  | 'onContextMenu'
  | 'onKeyDownCapture'
  | 'onPointerDownCapture'
  | 'onPointerMoveCapture'
  | 'onPointerUpCapture'
  | 'onPointerCancelCapture'
  | 'onClickCapture'
>;

export function useMapMenuTrigger({
  tokens,
  cursorHex,
  onMapMenu,
}: {
  readonly tokens: readonly IUnitToken[];
  /** Where a key opens the menu: the cursor, else the selected unit. */
  readonly cursorHex: IHexCoordinate | null;
  readonly onMapMenu: ((request: IMapMenuRequest) => void) | undefined;
}): TriggerProps {
  const latest = useRef({ tokens, cursorHex, onMapMenu });
  latest.current = { tokens, cursorHex, onMapMenu };
  const enabled = onMapMenu !== undefined;
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  return useMemo(() => {
    if (!enabled) return {};
    let pressed = false;
    const cancelPress = (): void => {
      window.clearTimeout(press.current?.timer);
      press.current = null;
    };
    const open = (
      hex: IHexCoordinate,
      x: number,
      y: number,
      target: EventTarget | null = null,
    ): void => {
      const here = unitsKnownAt(latest.current.tokens, hex);
      const pointed = unitIdOf(target);
      const unit = here.find(({ unitId }) => unitId === pointed) ?? here[0];
      latest.current.onMapMenu?.({
        hex,
        unitId: unit?.unitId ?? null,
        ...(here.length > 1
          ? { unitIds: here.map(({ unitId }) => unitId) }
          : {}),
        x,
        y,
      });
    };
    return {
      onContextMenu: (event) => {
        const hex = hexOf(event.target, latest.current.tokens);
        if (!hex) return;
        event.preventDefault();
        // The long press has already opened it, or this is its native twin.
        if (pressed) return;
        if (press.current) {
          cancelPress();
          pressed = true;
        }
        open(hex, event.clientX, event.clientY, event.target);
      },
      onKeyDownCapture: (event) => {
        const asked =
          event.key === 'ContextMenu' ||
          (event.key === 'F10' && event.shiftKey);
        const hex = latest.current.cursorHex;
        if (!asked || !hex) return;
        event.preventDefault();
        event.stopPropagation();
        const mark =
          event.currentTarget.querySelector(
            `[data-testid="tabletop-keyboard-cursor"]`,
          ) ??
          event.currentTarget.querySelector(`[data-hex="${hex.q},${hex.r}"]`) ??
          event.currentTarget;
        const box = mark.getBoundingClientRect();
        open(hex, box.left + box.width / 2, box.top + box.height / 2);
      },
      onPointerDownCapture: (event) => {
        cancelPress();
        pressed = false;
        // A second finger is a pinch.
        if (event.pointerType !== 'touch' || event.isPrimary === false) return;
        const hex = hexOf(event.target, latest.current.tokens);
        if (!hex) return;
        const { clientX: x, clientY: y, target } = event;
        const timer = window.setTimeout(() => {
          press.current = null;
          pressed = true;
          open(hex, x, y, target);
        }, LONG_PRESS_MS);
        press.current = { timer, x, y };
      },
      onPointerMoveCapture: (event) => {
        const start = press.current;
        if (
          start &&
          Math.hypot(event.clientX - start.x, event.clientY - start.y) >
            LONG_PRESS_TRAVEL_PX
        )
          cancelPress();
      },
      onPointerUpCapture: cancelPress,
      onPointerCancelCapture: cancelPress,
      // Lifting the finger after a long press must not also give an order.
      onClickCapture: (event) => {
        if (!pressed) return;
        pressed = false;
        event.preventDefault();
        event.stopPropagation();
      },
    };
  }, [enabled]);
}
