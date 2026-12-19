/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import { useRef } from 'react';

export interface IUnitCycle {
  readonly previous: () => void;
  readonly next: () => void;
  readonly swipe: React.ButtonHTMLAttributes<HTMLButtonElement>;
}

/** Both name buttons use the same wrapping order, pointer capture and tap
 * suppression. The caller supplies only the units this viewer may choose. */
export function useUnitCycle(
  units: readonly { readonly id: string }[],
  current: string | null,
  select: ((id: string) => void) | undefined,
): IUnitCycle | null {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const swiped = useRef(false);
  if (!select) return null;
  if (units.length < 2) return null;
  const index = units.findIndex((unit) => unit.id === current);
  const previous = () =>
    select(
      units[((index < 0 ? 0 : index) + units.length - 1) % units.length].id,
    );
  const next = () => select(units[(index + 1) % units.length].id);
  const swipe: React.ButtonHTMLAttributes<HTMLButtonElement> = {
    onPointerDown(e) {
      if (e.button !== 0 || !e.isPrimary) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      swiped.current = false;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerUp(e) {
      const p = start.current;
      if (!p || p.id !== e.pointerId) return;
      start.current = null;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      const distance = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(distance) < 24) return;
      swiped.current = true;
      if (distance < 0) next();
      else previous();
    },
    onLostPointerCapture() {
      start.current = null;
    },
    onPointerCancel() {
      start.current = null;
    },
    onClickCapture(e) {
      if (swiped.current && e.detail !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      swiped.current = false;
    },
  };
  return { previous, next, swipe };
}
