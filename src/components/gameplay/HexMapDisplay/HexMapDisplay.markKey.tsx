/**
 * The movement key of a battle, with the colours, letters and + marks of the
 * reachable hexes. It reads the marks off the drawn SVG, so it shows only what
 * is on the map right now. Each gait has one line. Both screen sizes open the
 * key from the map tools.
 */
import React from 'react';

import type { MapMovementPointLegendState } from '@/types/gameplay/MapMovementLegend';

import { MovementType } from '@/types/gameplay';

import { battleStyles as styles } from '../compactBattle/battleStyles';
import { MOVEMENT_TYPE_LABEL } from '../movementTypeLabels';
import { formatMovementTypeLabel } from './HexCell.movementOptionSummaries';
import { MapMovementPointLegend } from './HexMapDisplay.mpLegend';
import { usePaintedMarks } from './HexMapDisplay.paintKey';

const GAITS = [
  MovementType.Walk,
  MovementType.Run,
  MovementType.Sprint,
  MovementType.Evade,
  MovementType.Jump,
] as const;
/** Gaits the movement key has no line for. */
const UNKEYED = [MovementType.Sprint, MovementType.Evade];

const THRESHOLD = '[data-testid="movement-band-mark"]';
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

export function MapMarkKey({
  svgRef,
  framed,
  legend,
}: {
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  readonly framed?: boolean;
  readonly legend: MapMovementPointLegendState;
}): React.ReactElement {
  const marks = usePaintedMarks(svgRef, readMarks, framed).split(' ');
  const threshold = marks.find((mark) => mark.startsWith('+'));
  const priced = (type: MovementType): string | undefined =>
    marks.includes('price:' + type) ? formatMovementTypeLabel(type) : undefined;
  const others = UNKEYED.filter(priced);
  return (
    <>
      <MapMovementPointLegend
        {...legend}
        keyOnly
        inMapKey
        mapMarks={{
          prices: {
            walk: priced(MovementType.Walk),
            run: priced(MovementType.Run),
            jump: priced(MovementType.Jump),
          },
          zones: (['walk', 'run'] as const).filter((zone) =>
            marks.includes('zone:' + zone),
          ),
          threshold: Boolean(threshold),
        }}
      />
      {(others.length > 0 || threshold) && (
        <ul
          aria-label="Map Marks"
          data-testid="map-mark-key"
          className={styles.markKey}
        >
          {others.map((type) => (
            <li key={type}>
              <b data-price="">{priced(type)}</b> {MOVEMENT_TYPE_LABEL[type]}
            </li>
          ))}
          {threshold && (
            <li title="Past a line with this mark, your unit is that much harder to hit">
              <b data-threshold="">{threshold}</b> You Are Harder to Hit
            </li>
          )}
        </ul>
      )}
    </>
  );
}
