/**
 * The short key for what the board is painting right now. It reads the
 * `data-map-key` marks off the drawn SVG, so a layer that paints nothing is
 * never listed.
 */
import React, { useId, useLayoutEffect, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleAction, battleWindowClass } from '../compactBattle/BattleWindow';
import { mapKeyEntries, type IMapKeyEntry } from './mapPaintEntries';
import { hexPath } from './renderHelpers';
import { useMapFillStrengths } from './useMapFillStrengths';

/** Narrower maps (phones) start with the key folded away. */
const OPEN_FROM_WIDTH_PX = 640;

export function isNarrowMap(width: number | undefined): boolean {
  return width !== undefined && width < OPEN_FROM_WIDTH_PX;
}

const readPaintedIds = (svg: SVGSVGElement): string => {
  const ids = new Set<string>();
  svg
    .querySelectorAll('[data-map-key]')
    .forEach((node) => ids.add(node.getAttribute('data-map-key') ?? ''));
  return Array.from(ids).sort().join(' ');
};

/** What `readMarks` finds on the map, renewed when the map draws or drops
 * something. A redraw that leaves the same marks renders nothing. It starts
 * with the commit that brings the board, so the key is in the first paint. */
export function usePaintedMarks(
  svgRef: React.RefObject<SVGSVGElement | null>,
  readMarks: (svg: SVGSVGElement) => string,
  framed = true,
): string {
  const [painted, setPainted] = useState('');
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg || !framed) return;
    const read = (): void => setPainted(readMarks(svg));
    read();
    const observer = new MutationObserver(read);
    observer.observe(svg, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-map-key'],
    });
    return () => observer.disconnect();
  }, [svgRef, readMarks, framed]);
  return painted;
}

function Swatch({
  entry,
}: {
  readonly entry: IMapKeyEntry;
}): React.ReactElement {
  if (entry.icon)
    return (
      <AppIcon
        name={entry.icon}
        size="inline"
        data-swatch
        style={{ color: entry.fill }}
      />
    );
  const { shape = 'hex' } = entry;
  const outline = hexPath(0, 0, 8, shape === 'partial' ? 0 : undefined);
  return (
    <svg
      width={18}
      height={16}
      viewBox="-9 -8 18 16"
      className="shrink-0"
      aria-hidden="true"
    >
      {shape === 'dot' && <circle data-swatch r={4} fill={entry.fill} />}
      {shape === 'chevron' && (
        <path
          data-swatch
          d="M-6 3 L0 -5 L6 3"
          fill="none"
          stroke={entry.fill}
          strokeWidth={2.5}
        />
      )}
      {shape === 'bar' && (
        <path data-swatch d="M-6 0 H6" stroke={entry.fill} strokeWidth={3} />
      )}
      {(shape === 'hex' || shape === 'partial') && (
        <>
          {entry.keyline && (
            <path
              d={outline}
              fill="none"
              stroke={entry.keyline}
              strokeWidth={4}
            />
          )}
          <path
            data-swatch
            d={outline}
            fill={entry.fill ?? 'none'}
            fillOpacity={entry.fillOpacity}
            stroke={entry.edge}
            strokeWidth={1.5}
            strokeDasharray={entry.dash}
          />
          {entry.pattern && <path d={outline} fill={entry.pattern} />}
        </>
      )}
      {shape === 'dot' && entry.edge && (
        <path d={outline} fill="none" stroke={entry.edge} strokeWidth={1.5} />
      )}
    </svg>
  );
}

export function MapPaintKey({
  svgRef,
  framed,
  viewportWidth,
  inMovementLegend = false,
  inView = false,
  startsFolded = false,
  choice,
  movementKey,
}: {
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  readonly framed?: boolean;
  readonly viewportWidth?: number;
  /** Rendered inside the movement legend, which already explains its bands. */
  readonly inMovementLegend?: boolean;
  /** The guided View menu supplies the window and an icon button slot. */
  readonly inView?: boolean;
  /** For a panel over the board that would cover hexes with the key open. */
  readonly startsFolded?: boolean;
  /** Whether the player opened or folded the key; undefined before that. */
  readonly choice: readonly [
    boolean | undefined,
    (open: boolean | undefined) => void,
  ];
  /** The movement key, when this one button opens both. */
  readonly movementKey?: React.ReactNode;
}): React.ReactElement | null {
  const painted = usePaintedMarks(svgRef, readPaintedIds, framed).split(' ');
  const battle = useBattleSurface();
  const strengths = useMapFillStrengths();
  const [chosen, setOpen] = choice;
  const open = chosen ?? (!startsFolded && !isNarrowMap(viewportWidth));
  const listId = useId();
  const entries = mapKeyEntries(strengths)
    .filter(
      (entry) =>
        painted.includes(entry.id) &&
        !((inMovementLegend || movementKey) && entry.inMovementLegend),
    )
    // A full fill and its bare mark share a label: keep the fill.
    .filter(
      (entry, index, all) =>
        all.findIndex((other) => other.label === entry.label) === index,
    );
  if (entries.length === 0 && !movementKey) return null;
  const toggle = {
    'aria-expanded': open,
    'aria-controls': listId,
    onClick: () => setOpen(!open),
  };
  const embedded = battle || inView;
  return (
    <div
      role="group"
      aria-label="Map Key"
      data-testid="map-paint-key"
      data-paint-key
      data-map-label-inset={(!embedded && !inMovementLegend) || undefined}
      className={`text-text-theme-secondary pointer-events-none flex flex-col items-start gap-0.5 text-xs leading-tight ${
        embedded
          ? ''
          : inMovementLegend
            ? 'basis-full'
            : `${battleWindowClass} absolute bottom-20 left-2 max-w-[calc(100%-12rem)] px-2 py-1 lg:bottom-2`
      }`}
    >
      {inView ? (
        <BattleAction icon="map-key" label="Map Key" {...toggle} />
      ) : (
        <button
          type="button"
          className="text-text-theme-primary focus-visible:ring-tactical-primary rounded-tag pointer-events-auto px-1 py-0.5 font-semibold focus-visible:ring-2 focus-visible:outline-none"
          aria-label="Map Key"
          title="Map Key"
          {...toggle}
        >
          {battle ? (
            <AppIcon name="map-key" className="size-5" />
          ) : (
            <span>
              Map Key{' '}
              <AppIcon
                name={open ? 'chevron-down' : 'chevron-right'}
                size="inline"
              />
            </span>
          )}
        </button>
      )}
      <div data-key-body hidden={!open} className="flex flex-col gap-0.5">
        {open && movementKey}
        <ul
          id={listId}
          hidden={!open}
          tabIndex={inView && open ? 0 : undefined}
          className={
            open ? 'flex flex-wrap items-center gap-x-2 gap-y-0.5' : ''
          }
        >
          {open &&
            entries.map((entry) => (
              <li key={entry.id} className="flex items-center gap-1">
                <Swatch entry={entry} />
                <span>{entry.label}</span>
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}
