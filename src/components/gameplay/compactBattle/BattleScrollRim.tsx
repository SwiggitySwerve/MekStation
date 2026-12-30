import React, { useLayoutEffect, useRef } from 'react';

/** Wrapping text can put the start of a button just above the fold. Size
 * the opening view once per layout, independent of the current scroll. */
function partialAction(rows: Element, previous: number): number {
  const group = rows.querySelector('[data-whole-actions]');
  if (!group || rows.scrollHeight <= rows.clientHeight) return 0;
  const view = rows.getBoundingClientRect();
  // The last trim is already missing from the measured height.
  const start = view.top - rows.scrollTop;
  const end = start + view.height + previous;
  for (const action of group.querySelectorAll('button, select, summary')) {
    const box = action.getBoundingClientRect();
    if (box.top >= start + 44 && box.top < end && box.bottom > end)
      return end - box.top;
  }
  return 0;
}

/** Place immediately before the scrolling list. Clip the highlight in
 * viewport percentages so a non-scaling stroke still tracks a tall list. */
export function BattleScrollRim({
  count,
  className,
}: {
  /** Lists with a variable-height body can observe its contents instead. */
  readonly count?: number;
  readonly className: string;
}): React.ReactElement {
  const indicator = useRef<SVGPathElement>(null);
  useLayoutEffect(() => {
    const marker = indicator.current!;
    const rows = marker.ownerSVGElement!.nextElementSibling!;
    const track = () => {
      const { scrollTop, scrollHeight, clientHeight } = rows;
      const total = Math.max(1, scrollHeight);
      const top = Math.max(0, Math.min(scrollTop, total - clientHeight));
      const bottom = Math.max(0, total - clientHeight - top);
      marker.style.clipPath =
        'inset(' +
        (100 * top) / total +
        '% 0 ' +
        (100 * bottom) / total +
        '% 0)';
      const scrolling = clientHeight < scrollHeight;
      marker.style.opacity = scrolling ? '1' : '0';
      marker.ownerSVGElement!.toggleAttribute('data-scrolling', scrolling);
      marker.ownerSVGElement!.toggleAttribute('data-scrolled', top > 0);
    };
    const frame = rows.closest<HTMLElement>('[data-battle-window]');
    let trim = 0;
    const measure = () => {
      track();
      if (!frame || count !== undefined) return;
      const next = partialAction(rows, trim);
      if (next === trim) return;
      trim = next;
      if (trim) frame.style.setProperty('--row-trim', trim + 'px');
      else frame.style.removeProperty('--row-trim');
    };
    measure();
    const observer =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(rows);
    if (count === undefined) {
      for (const child of rows.children) observer?.observe(child);
    }
    rows.addEventListener('scroll', track);
    return () => {
      observer?.disconnect();
      rows.removeEventListener('scroll', track);
      if (trim) frame?.style.removeProperty('--row-trim');
    };
  }, [count]);
  const curve = 'M9 2Q-7 50 9 98';
  return (
    <svg
      data-wheel-rim=""
      className={className}
      viewBox="0 0 10 100"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d={curve} opacity="0.65" vectorEffect="non-scaling-stroke" />
      <path
        ref={indicator}
        d={curve}
        strokeWidth={4}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
