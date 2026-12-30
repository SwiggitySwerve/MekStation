import React, { useEffect, useRef, useState } from 'react';

import {
  LONG_PRESS_MS,
  LONG_PRESS_TRAVEL_PX,
} from '../HexMapDisplay/useMapMenuTrigger';
import { BattleWindow } from './BattleWindow';
import styles from './BattleWindow.module.css';

interface IHint {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly above: boolean;
}

/** A held tool explains itself. The map owns holds over hexes, and
 * correction steppers already repeat while held. */
export function BattleControlHint(): React.ReactElement {
  const anchor = useRef<HTMLSpanElement>(null);
  const [hint, show] = useState<IHint>();
  useEffect(() => {
    const board = anchor.current?.parentElement;
    if (!board) return;
    let timer: number | undefined;
    let start: PointerEvent | undefined;
    let held: Element | null = null;
    const end = () => {
      window.clearTimeout(timer);
      start = undefined;
      show(undefined);
    };
    const down = (event: PointerEvent) => {
      end();
      held = null;
      if (
        event.pointerType !== 'touch' ||
        !event.isPrimary ||
        !(event.target instanceof Element)
      )
        return;
      const button = event.target.closest<HTMLElement>('button, a[href]');
      if (
        !button ||
        button.hasAttribute('data-repeat') ||
        !button.querySelector('svg')
      )
        return;
      const label = button.title || button.getAttribute('aria-label');
      if (!label) return;
      start = event;
      timer = window.setTimeout(() => {
        if (!board.contains(button)) return;
        held = button;
        const rect = button.getBoundingClientRect();
        const bounds = board.getBoundingClientRect();
        const above = rect.top - bounds.top > bounds.height / 2;
        show({
          label,
          x: rect.left - bounds.left + rect.width / 2,
          y: (above ? rect.top : rect.bottom) - bounds.top,
          above,
        });
      }, LONG_PRESS_MS);
    };
    const move = (e: PointerEvent) => {
      if (
        start &&
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >
          LONG_PRESS_TRAVEL_PX
      )
        end();
    };
    const click = (e: MouseEvent) => {
      if (
        !held ||
        !e.detail ||
        !(e.target instanceof Node) ||
        !held.contains(e.target)
      )
        return;
      held = null;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const menu = (e: MouseEvent) => {
      if (start) e.preventDefault();
    };
    board.addEventListener('pointerdown', down, true);
    board.addEventListener('pointermove', move, true);
    board.addEventListener('click', click, true);
    board.addEventListener('contextmenu', menu, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
    window.addEventListener('blur', end);
    return () => {
      window.clearTimeout(timer);
      board.removeEventListener('pointerdown', down, true);
      board.removeEventListener('pointermove', move, true);
      board.removeEventListener('click', click, true);
      board.removeEventListener('contextmenu', menu, true);
      window.removeEventListener('pointerup', end, true);
      window.removeEventListener('pointercancel', end, true);
      window.removeEventListener('blur', end);
    };
  }, []);
  return (
    <span ref={anchor} className={styles.hintAnchor}>
      {hint && (
        <BattleWindow
          at="tools"
          role="tooltip"
          className={styles.touchHint}
          style={
            { '--hint-x': hint.x + 'px', top: hint.y } as React.CSSProperties
          }
          data-above={hint.above || undefined}
        >
          {hint.label}
        </BattleWindow>
      )}
    </span>
  );
}
