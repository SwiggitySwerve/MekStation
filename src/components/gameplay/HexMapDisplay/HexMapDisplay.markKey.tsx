/**
 * The words for the letters and + marks on the reachable hexes. It reads the
 * marks off the drawn SVG, so it explains only what is on the map right now
 * and nothing the viewer cannot see there.
 */
import React from 'react';

import { MovementType } from '@/types/gameplay';

import styles from '../compactBattle/CompactBattle.module.css';
import { usePaintedMarks } from './HexMapDisplay.paintKey';

const GAITS = [
  [MovementType.Walk, 'W', 'Walk'],
  [MovementType.Run, 'R', 'Run'],
  [MovementType.Jump, 'J', 'Jump'],
] as const;

function readMarks(svg: SVGSVGElement): string {
  const drawn: string[] = [];
  for (const [type, letter] of GAITS)
    if (svg.querySelector(`[data-movement-badge-type="${type}"]`))
      drawn.push(letter);
  const evasion = Array.from(
    svg.querySelectorAll('[data-testid="movement-band-mark"]'),
    (mark) => Number(mark.getAttribute('data-evasion')),
  );
  if (evasion.length > 0) drawn.push(`+${Math.min(...evasion)}`);
  return drawn.join(' ');
}

export function MapMarkKey({
  svgRef,
}: {
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
}): React.ReactElement | null {
  const drawn = usePaintedMarks(svgRef, readMarks).split(' ');
  const threshold = drawn.find((mark) => mark.startsWith('+'));
  const gaits = GAITS.filter(([, letter]) => drawn.includes(letter));
  if (gaits.length === 0 && !threshold) return null;
  return (
    <ul
      aria-label="Map Marks"
      data-testid="map-mark-key"
      className={styles.markKey}
    >
      {gaits.map(([, letter, word]) => (
        <li key={letter}>
          <b>{letter}</b> {word}
        </li>
      ))}
      {threshold && (
        <li title="Past a line with this mark, the unit is that much harder to hit">
          <b data-threshold="">{threshold}</b> Harder to Hit
        </li>
      )}
    </ul>
  );
}
