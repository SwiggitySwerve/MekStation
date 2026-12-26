/**
 * Drag the edge up or down like a wheel, or slide left onto a visible
 * choice. A mouse may also scroll over the wheel and rest on a mount to
 * preview it. Browsing stays local. Only a completed pick starts aiming. The
 * open arc stays for more picks until a target is chosen, a press outside it,
 * Escape or its grip.
 */
import type React from 'react';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useScrollSteps } from './useScrollSteps';

export const WEAPON_WHEEL_STEP = 36;
const DEAD_ZONE = 6;

interface IDrag {
  readonly pointer: number;
  readonly start: number;
  readonly x: number;
  readonly y: number;
  readonly fromGrip: boolean;
  anchor: number;
  moved: boolean;
}

interface IWheelSlot {
  readonly index: number;
  readonly offset: number;
}

interface IWeaponWheel {
  readonly grip: React.RefObject<HTMLButtonElement | null>;
  readonly active: number;
  readonly expanded: boolean;
  readonly input: React.HTMLAttributes<HTMLDivElement>;
  readonly slots: readonly IWheelSlot[];
  readonly choose: (index: number) => void;
  readonly toggle: () => void;
  readonly turn: (delta: number) => void;
}

/** The next five slots wrap at either end, without repeating short lists. */
function wheelSlots(count: number, center: number): IWheelSlot[] {
  const length = Math.min(5, count);
  return Array.from({ length }, (_, i) => {
    const offset = i - Math.floor((length - 1) / 2);
    return { offset, index: (center + offset + count) % count };
  });
}

export function useWeaponWheel(
  selected: number,
  target: string | null,
  available: readonly boolean[],
  pick: (index: number) => void,
): IWeaponWheel {
  const [preview, setPreview] = useState<number | null>(null);
  const [pointed, setPointed] = useState<number | null>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const drag = useRef<IDrag | null>(null);
  // The last pick stays highlighted when the mouse leaves the arc.
  const picked = useRef<number | null>(null);
  const suppress = useRef(false);
  const handledSpace = useRef(false);
  const count = available.length;
  const center = preview !== null && preview < count ? preview : selected;
  const active = pointed != null && pointed < count ? pointed : center;
  const expanded = count > 1 && preview !== null;
  const slots = expanded
    ? wheelSlots(count, center)
    : [{ index: selected, offset: 0 }];

  /** Turn the arc to a mount, or close it with null. */
  const roll = useCallback((index: number | null, under?: number | null) => {
    picked.current = null;
    setPointed(under ?? null);
    setPreview(index);
  }, []);
  const close = useCallback(
    (restoreFocus = true) => {
      if (drag.current?.moved) suppress.current = true;
      drag.current = null;
      roll(null);
      if (restoreFocus) grip.current?.focus({ preventScroll: true });
    },
    [roll],
  );

  useEffect(() => {
    if (!expanded) return;
    // Map and menu gestures outside the arc still reach their own controls.
    const outside = (event: PointerEvent) => {
      if (
        event.isPrimary !== false &&
        !grip.current?.parentElement?.contains(event.target as Node)
      )
        close(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) close(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
    };
  }, [expanded, close]);

  // The picks went to this target; the arc would cover its shot's controls.
  useEffect(() => {
    if (target) close(false);
  }, [target, close]);

  /** Pick from the open arc, which stays where it is for the next pick. */
  function choose(index: number) {
    if (!available[index]) return;
    picked.current = index;
    setPointed(index);
    pick(index);
  }
  // Keep damaged and spent weapons inspectable in the arc, but skip them
  // when rolling to a ready mount. A complete revolution returns to start.
  function step(from: number, delta: number): number {
    const direction = Math.sign(delta);
    const ready = available.filter(Boolean).length;
    if (!ready || !delta) return from;
    const steps = ((Math.abs(delta) - 1) % ready) + 1;
    let next = from;
    for (let remaining = steps; remaining > 0; remaining--) {
      do next = (next + direction + count) % count;
      while (!available[next]);
    }
    return next;
  }
  function position(e: React.PointerEvent, d: IDrag) {
    const dy = d.y - e.clientY;
    if (d.fromGrip && d.x - e.clientX > 26) {
      // Freeze the arc as the finger moves onto it. The button underneath
      // stays put while the highlighted weapon follows the finger.
      const nearest = wheelSlots(count, d.anchor).reduce((best, slot) =>
        Math.abs(slot.offset * WEAPON_WHEEL_STEP + dy) <
        Math.abs(best.offset * WEAPON_WHEEL_STEP + dy)
          ? slot
          : best,
      );
      return { center: d.anchor, pointed: nearest.index };
    }
    d.anchor = step(d.start, Math.round(dy / WEAPON_WHEEL_STEP));
    return { center: d.anchor, pointed: null };
  }
  function cancel(e: React.PointerEvent) {
    if (drag.current?.pointer === e.pointerId) close();
  }
  /** A mouse rests on the arc without pressing. Show that mount's arc on
   * the map while it is under the cursor. Touch has no resting pointer. */
  function hover(e: React.PointerEvent) {
    if (e.pointerType !== 'mouse' || drag.current || !expanded) return;
    const mount = (e.target as Element).closest('[data-wheel-offset]');
    const offset = Number(mount?.getAttribute('data-wheel-offset'));
    const slot = mount && slots.find((s) => s.offset === offset);
    setPointed(slot ? slot.index : picked.current);
  }
  const multiple = count > 1;
  // Scrolling opens the arc and rolls it, exactly like the arrow keys.
  useScrollSteps(
    () => grip.current?.parentElement,
    multiple,
    (direction) => {
      if (drag.current) return;
      roll(step(center, direction));
    },
  );

  const input: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      if (e.button !== 0 || e.isPrimary === false) return;
      // Capture is lost silently when its button unmounts. Never let that
      // abandoned press block the same pointer from starting again.
      if (drag.current && drag.current.pointer !== e.pointerId) return;
      drag.current = null;
      suppress.current = false;
      const button = (e.target as Element).closest('button');
      if (!button || button.disabled || !button.hasAttribute('data-wheel-drag'))
        return;
      drag.current = {
        pointer: e.pointerId,
        start: center,
        anchor: center,
        x: e.clientX,
        y: e.clientY,
        fromGrip: button === grip.current,
        moved: false,
      };
      // Capture on the button for a tap. Once rolling, transfer to the
      // stable parent before the original blade can rotate out of view.
      try {
        button.setPointerCapture?.(e.pointerId);
      } catch {
        // A pointer released before this handler ran cannot be captured.
      }
    },
    onPointerMove(e) {
      const d = drag.current;
      if (!d) return hover(e);
      if (d.pointer !== e.pointerId) return;
      // Every mouse shares one pointer id. Without a held button this is a
      // hover after a release the rail never received, not a drag.
      if (e.pointerType === 'mouse' && e.buttons === 0) return close(false);
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DEAD_ZONE) return;
        d.moved = true;
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // The drag still follows moves that bubble from the button.
        }
      }
      const next = position(e, d);
      roll(next.center, next.pointed);
    },
    onPointerUp(e) {
      const d = drag.current;
      if (!d || d.pointer !== e.pointerId) return;
      drag.current = null;
      if (!d.moved) return;
      suppress.current = true;
      const next = position(e, d);
      const index = next.pointed ?? next.center;
      close();
      const stayed =
        index === d.start &&
        Math.abs(e.clientY - d.y) < WEAPON_WHEEL_STEP / 2 &&
        d.x - e.clientX <= 26;
      if (!stayed && available[index]) pick(index);
    },
    onPointerCancel: cancel,
    onPointerOver: hover,
    onPointerLeave(e) {
      if (e.pointerType === 'mouse' && !drag.current)
        setPointed(picked.current);
    },
    onLostPointerCapture(e) {
      // Transferring from a button to the rail also emits lostcapture.
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
      cancel(e);
    },
    onClickCapture(e) {
      if (!suppress.current || e.detail === 0) return;
      suppress.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onKeyUp(e) {
      // Browsers click a button when Space is released. The press already
      // picked the mount, so that click must not reopen the wheel.
      if (e.key === ' ' && handledSpace.current) e.preventDefault();
      handledSpace.current = false;
    },
    onKeyDown(e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const key = e.key;
      handledSpace.current = false;
      if (key === 'Escape' && (expanded || drag.current)) close();
      else if (key === 'ArrowUp' || key === 'ArrowDown')
        roll(step(center, key === 'ArrowUp' ? -1 : 1));
      else if (key === 'Home' || key === 'End')
        roll(step(key === 'Home' ? count - 1 : 0, key === 'Home' ? 1 : -1));
      else if (
        (key === 'Enter' || key === ' ') &&
        expanded &&
        e.target === grip.current
      ) {
        handledSpace.current = key === ' ';
        // The highlighted mount is the pick, including one under the mouse.
        choose(active);
      } else return;
      e.preventDefault();
      e.stopPropagation();
      grip.current?.focus({ preventScroll: true });
    },
  };
  return {
    grip,
    active,
    expanded,
    input: multiple ? input : {},
    slots,
    choose,
    toggle: () => (expanded ? close() : roll(selected)),
    turn: (delta: number) => roll(step(center, delta)),
  };
}
