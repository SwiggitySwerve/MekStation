/**
 * Focus return for a keyboard Lock In. An accepted order unmounts the
 * composer and its focused Lock In button, which drops focus to the page
 * body. When that happens after a keyboard Lock In, focus moves to the
 * tactical map, the anchor the inspector also returns focus to. Repeats of a
 * held Enter then land on the map, where the turn rail ignores repeats.
 *
 * The hook never moves focus after a pointer Lock In, a declined order, or
 * once focus has moved to another element or the pointer is used.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import type React from 'react';

import { useCallback, useEffect, useRef } from 'react';

/** The tactical map's focusable battlefield (`HexMapDisplay`). */
const MAP_FOCUS_ANCHOR_SELECTOR = 'svg[data-testid="hex-grid"][tabindex="0"]';

function focusMapAnchor(): void {
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const anchor = document.querySelector<SVGSVGElement>(
    MAP_FOCUS_ANCHOR_SELECTOR,
  );
  if (!anchor || anchor.closest('[aria-hidden="true"], [hidden], [inert]'))
    return;
  anchor.focus({ preventScroll: true });
}

export interface ILockInFocusReturn {
  /** Call from Lock In's click handler before committing. */
  readonly armFromClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  /** Spread onto the Lock In button. */
  readonly onBlur: (event: React.FocusEvent<HTMLButtonElement>) => void;
}

/**
 * @param declined Outcome feedback for the last Lock In; any value disarms.
 */
export function useLockInFocusReturn(declined: unknown): ILockInFocusReturn {
  const armed = useRef(false);

  const armFromClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      // Keyboard activation clicks with `detail` 0; pointer clicks count up.
      armed.current =
        event.detail === 0 && document.activeElement === event.currentTarget;
    },
    [],
  );

  const onBlur = useCallback((event: React.FocusEvent<HTMLButtonElement>) => {
    if (event.relatedTarget) armed.current = false;
  }, []);

  useEffect(() => {
    if (declined) armed.current = false;
  }, [declined]);

  useEffect(() => {
    const disarm = (): void => {
      armed.current = false;
    };
    document.addEventListener('pointerdown', disarm, true);
    return () => {
      document.removeEventListener('pointerdown', disarm, true);
      if (armed.current) focusMapAnchor();
    };
  }, []);

  return { armFromClick, onBlur };
}
