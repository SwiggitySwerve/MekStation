import React, { useEffect, useState } from 'react';

/**
 * Controls the minimap must never sit on: the camera toolbar
 * (HexMapDisplay.controls) and any host control marked
 * `data-minimap-avoid` (the compact rails and phase band).
 */
export const MINIMAP_AVOID_SELECTOR =
  '[data-testid="zoom-controls"], [data-minimap-avoid]';
/** Clear px kept between the minimap and a control it avoids. */
export const MINIMAP_AVOID_GAP = 8;

export interface IHostSize {
  readonly width: number;
  readonly height: number;
}

interface IMeasuredBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function boxesCollide(a: IMeasuredBox, b: IMeasuredBox, gap: number): boolean {
  return (
    a.left < b.right + gap &&
    b.left < a.right + gap &&
    a.top < b.bottom + gap &&
    b.top < a.bottom + gap
  );
}

function measured(box: DOMRect): boolean {
  return box.width > 0 && box.height > 0;
}

/**
 * Host measurements: the map area's size (its aspect is the one the main
 * map letterboxes into, and it bounds the minimap frame), and whether the
 * minimap's box would collide with a control it avoids. The minimap stays
 * laid out while yielded, so its own box is always measurable, and it is
 * observed too, so a refit frame re-checks the controls. jsdom reports zero
 * boxes; unmeasured means "show" and "no host size".
 */
export function useMinimapHostLayout(
  containerRef: React.RefObject<HTMLDivElement | null>,
  visible: boolean,
): { readonly yielded: boolean; readonly host?: IHostSize } {
  const [layout, setLayout] = useState<{
    yielded: boolean;
    host?: IHostSize;
  }>({ yielded: false });

  useEffect(() => {
    const el = containerRef.current;
    const host = el?.offsetParent ?? el?.parentElement;
    if (!el || !(host instanceof HTMLElement)) return;
    const controls = Array.from(
      host.querySelectorAll(MINIMAP_AVOID_SELECTOR),
    ).filter((control) => !el.contains(control));
    const check = (): void => {
      const own = el.getBoundingClientRect();
      const yielded =
        measured(own) &&
        controls.some((control) => {
          const box = control.getBoundingClientRect();
          return measured(box) && boxesCollide(own, box, MINIMAP_AVOID_GAP);
        });
      const w = host.clientWidth;
      const h = host.clientHeight;
      const size = w > 0 && h > 0 ? { width: w, height: h } : undefined;
      setLayout((prev) =>
        prev.yielded === yielded &&
        prev.host?.width === size?.width &&
        prev.host?.height === size?.height
          ? prev
          : { yielded, host: size },
      );
    };
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(host);
    observer.observe(el);
    for (const control of controls) observer.observe(control);
    return () => observer.disconnect();
  }, [containerRef, visible]);

  return layout;
}
