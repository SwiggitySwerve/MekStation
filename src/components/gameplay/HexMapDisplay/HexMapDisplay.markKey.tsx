/**
 * The words for the colours, letters and + marks of the reachable hexes. It
 * reads them off the drawn SVG, so it explains only what is on the map right
 * now and nothing the viewer cannot see there. Where it would cover a unit, a
 * price or a mark it gives way.
 */
import React, { useLayoutEffect, useRef } from 'react';

import { MovementType } from '@/types/gameplay';

import { battleStyles as styles } from '../compactBattle/battleStyles';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { formatMovementTypeLabel } from './HexCell.movementOptionSummaries';
import { ZoneSwatch } from './HexMapDisplay.mpLegendGlyphs';
import { usePaintedMarks } from './HexMapDisplay.paintKey';

const GAITS = [
  MovementType.Walk,
  MovementType.Run,
  MovementType.Sprint,
  MovementType.Evade,
  MovementType.Jump,
] as const;

const PRICE = '[data-movement-badge-type]';
const THRESHOLD = '[data-testid="movement-band-mark"]';
const UNIT = '[data-testid^="unit-token-"]';
/** The board rests this long before the key looks for its room again. */
const SETTLE_MS = 120;

/** Words such as `zone:walk`, `price:run` and `+1`. */
function readMarks(svg: SVGSVGElement): string {
  const drawn: string[] = [];
  for (const type of GAITS) {
    if (svg.querySelector(`[data-testid="movement-band-${type}"]`))
      drawn.push('zone:' + type);
    if (svg.querySelector(`[data-movement-badge-type="${type}"]`))
      drawn.push('price:' + type);
  }
  const evasion = Array.from(svg.querySelectorAll(THRESHOLD), (mark) =>
    Number(mark.getAttribute('data-evasion')),
  );
  if (evasion.length > 0) drawn.push(`+${Math.min(...evasion)}`);
  return drawn.join(' ');
}

const meet = (a: DOMRect, b: DOMRect): boolean =>
  a.width > 0 &&
  b.width > 0 &&
  a.left < b.right &&
  b.left < a.right &&
  a.top < b.bottom &&
  b.top < a.bottom;

/** Hides the key while it lies on the board's units, prices or marks, or on a
 * button. It changes the one element, so nothing renders for it. */
function useGivesWay(
  svgRef: React.RefObject<SVGSVGElement | null>,
  drawn: string,
): React.RefObject<HTMLUListElement | null> {
  const key = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !drawn) return;
    const battle = key.current?.closest('[data-battle-root]');
    let timer = 0;
    const look = (): void => {
      const list = key.current;
      if (!list) return;
      // In the menu of a phone it covers nothing: the open panel does.
      if (list.closest('[data-battle-panel]')) {
        list.style.visibility = '';
        return;
      }
      const own = list.getBoundingClientRect();
      const covers = [
        ...svg.querySelectorAll([UNIT, PRICE, THRESHOLD].join()),
        // The controls beside the key and an open panel.
        ...(battle?.querySelectorAll('button') ?? []),
      ].some((item) => meet(own, item.getBoundingClientRect()));
      list.style.visibility = covers ? 'hidden' : '';
    };
    const later = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(look, SETTLE_MS);
    };
    look();
    const moved = new MutationObserver(later);
    moved.observe(svg, { attributeFilter: ['viewBox'] });
    // An opened panel brings buttons of its own.
    if (battle) moved.observe(battle, { attributeFilter: ['data-panel'] });
    const size =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    size?.observe(svg);
    // Larger text in the words beside the key pushes it along.
    const beside = key.current?.parentElement?.parentElement;
    for (const box of [key.current, beside]) if (box) size?.observe(box);
    return () => {
      window.clearTimeout(timer);
      moved.disconnect();
      size?.disconnect();
    };
  }, [svgRef, drawn]);
  return key;
}

export function MapMarkKey({
  svgRef,
  framed,
}: {
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  readonly framed?: boolean;
}): React.ReactElement | null {
  const drawn = usePaintedMarks(svgRef, readMarks, framed);
  const key = useGivesWay(svgRef, drawn);
  if (!drawn) return null;
  const marks = drawn.split(' ');
  const threshold = marks.find((mark) => mark.startsWith('+'));
  return (
    <ul
      ref={key}
      aria-label="Map Marks"
      data-testid="map-mark-key"
      className={styles.markKey}
    >
      {GAITS.map((type) => {
        const zone =
          (type === MovementType.Walk || type === MovementType.Run) &&
          marks.includes('zone:' + type) &&
          type;
        const price = marks.includes('price:' + type);
        if (!zone && !price) return null;
        return (
          <li key={type}>
            {zone && <ZoneSwatch zone={zone} />}
            {price && <b data-price="">{formatMovementTypeLabel(type)}</b>}{' '}
            {MOVEMENT_TYPE_LABEL[type]}
          </li>
        );
      })}
      {threshold && (
        <li title="Past a line with this mark, your unit is that much harder to hit">
          <b data-threshold="">{threshold}</b> You Are Harder to Hit
        </li>
      )}
    </ul>
  );
}
