/**
 * Identity header of the friendly gameplay record sheet: unit name, side
 * badge, destroyed state and the designation line.
 */
import React from 'react';

import { GameSide } from '@/types/gameplay';

import type { RecordSheetLocationProjection } from './recordSheetLiveFacts';

import { useBattleSides } from './battleSidesContext';
import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  SHEET_DAMAGE_CHIP,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { EXTRA_SIDE_LOOKS, isExtraSide, lobbySideName } from './sideLook';

// Kebab-slug form used to detect when the designation is just
// the unit name again in slug or verbatim form (re-audit VD-08: the rail
// header printed the unit's identity three times, once as a raw catalog
// slug). Real designations ('AS7-D' next to 'Atlas AS7-D') still render.
function toIdentitySlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function RecordSheetHeader({
  unitName,
  designation,
  destroyed,
  locations,
  side,
}: {
  readonly unitName: string;
  readonly designation: string;
  readonly destroyed: boolean;
  readonly locations: RecordSheetLocationProjection;
  readonly side: GameSide | undefined;
}): React.ReactElement {
  const loss = !!useBattleSurface()?.finished && destroyed;
  // List known losses without inferring which one destroyed the unit.
  const lost =
    loss && locations.status === 'available'
      ? locations.rows.filter((row) => row.destroyed).map((row) => row.label)
      : [];
  const status = destroyed && (
    <span className={SHEET_DAMAGE_CHIP} data-testid="record-sheet-destroyed">
      DESTROYED
    </span>
  );
  const designationDuplicatesName =
    toIdentitySlug(designation) === toIdentitySlug(unitName);
  return (
    <header className={`border-b pb-2.5 ${SHEET_TONE.border}`}>
      <div className="flex items-start gap-2">
        <h2
          className={`min-w-0 flex-1 text-base leading-tight font-semibold tracking-tight break-words ${SHEET_TONE.textStrong}`}
          data-testid="record-sheet-unit-name"
        >
          {unitName}
        </h2>
        {(side || destroyed) && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
            {side && <SideBadge side={side} />}
            {!loss && status}
          </div>
        )}
      </div>
      {loss && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          {status}
          {lost.length > 0 && <span>{lost.join(', ')} Lost</span>}
        </div>
      )}
      {!designationDuplicatesName && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${SHEET_TONE.muted}`}
        >
          <span className={SHEET_NUMBER} data-testid="record-sheet-designation">
            {designation}
          </span>
        </div>
      )}
    </header>
  );
}

/** Badge, wash and dot classes; a third side or later follows its own hue. */
function sideBadgeClasses(side: GameSide): readonly [string, string] {
  if (isExtraSide(side))
    return [
      `${EXTRA_SIDE_LOOKS[side].varClass} border-(--side-color)/40 bg-(--side-color)/10 text-(--side-color)`,
      'bg-(--side-color)',
    ];
  return side === GameSide.Player
    ? [
        'border-tactical-allied/40 bg-tactical-allied/10 text-tactical-allied',
        'bg-tactical-allied',
      ]
    : [
        'border-tactical-opposing/40 bg-tactical-opposing/10 text-tactical-opposing',
        'bg-tactical-opposing',
      ];
}

function SideBadge({ side }: { readonly side: GameSide }): React.ReactElement {
  const sides = useBattleSides();
  const names = useBattleSurface()?.finished?.sideNames;
  const [badge, dot] = sideBadgeClasses(side);
  return (
    <span
      className={`flex items-center gap-1 rounded-full border px-2 py-px text-[10px] font-semibold tracking-wider uppercase ${badge}`}
      data-testid="record-sheet-side-badge"
      data-side={side}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {lobbySideName(side, sides, names)}
    </span>
  );
}
