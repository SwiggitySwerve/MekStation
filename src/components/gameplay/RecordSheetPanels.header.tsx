/**
 * Identity header of the friendly gameplay record sheet: unit name, side
 * badge, destroyed state and the designation line.
 */
import React, { useContext } from 'react';
import { createPortal } from 'react-dom';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameSide } from '@/types/gameplay';

import type { RecordSheetLocationProjection } from './recordSheetLiveFacts';

import { useBattleSides } from './battleSidesContext';
import { useBattleSurface } from './compactBattle/BattleSurface';
import { SheetHosts } from './compactBattle/SheetNavigation';
import {
  SHEET_DAMAGE_CHIP,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { EXTRA_SIDE_LOOKS, isExtraSide, lobbySideName } from './sideLook';
import { shortDisplayName } from './tabletop/labelNames';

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
  sheetProgress,
}: {
  readonly unitName: string;
  readonly designation: string;
  readonly destroyed: boolean;
  readonly locations: RecordSheetLocationProjection;
  readonly side: GameSide | undefined;
  /** Set for the pinned sheet, empty when the active section fits. */
  readonly sheetProgress?: string;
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
  const pinned = sheetProgress !== undefined;
  const counted = !!sheetProgress && sheetProgress.length > 1;
  const chassis = pinned ? shortDisplayName(unitName, designation) : unitName;
  const splitName = pinned && unitName.startsWith(chassis + ' ');
  const heading = useContext(SheetHosts)?.heading;
  const Header = pinned ? 'div' : 'header';
  const identity = (
    <Header
      className={
        pinned
          ? '@container/sheet-identity min-w-0 flex-1 py-1'
          : `border-b pb-2 ${SHEET_TONE.border}`
      }
    >
      <div
        className={
          pinned
            ? 'flex flex-col items-start gap-0.5'
            : 'flex items-start gap-2'
        }
      >
        <h2
          className={`text-card min-w-0 flex-1 leading-tight font-semibold tracking-tight break-words ${SHEET_TONE.textStrong}`}
          data-testid="record-sheet-unit-name"
          title={unitName}
          aria-label={splitName ? unitName : undefined}
        >
          {splitName ? (
            <>
              {chassis}
              <span data-sheet-model="">{unitName.slice(chassis.length)}</span>
            </>
          ) : (
            unitName
          )}
        </h2>
        {(side || destroyed || sheetProgress) && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 pt-0.5">
            {side && (
              <SideBadge side={side} pinned={pinned} counted={counted} />
            )}
            {pinned && loss && (
              <AppIcon
                name="destroyed"
                size="inline"
                label="Unit destroyed"
                className="text-tactical-danger hidden"
                data-sheet-loss=""
              />
            )}
            {sheetProgress && (
              <small
                className="text-xs tabular-nums"
                data-sheet-progress={counted ? 'range' : 'direction'}
                title={
                  sheetProgress === '↓'
                    ? 'More below'
                    : sheetProgress === '↑'
                      ? 'More above'
                      : 'Visible rows'
                }
              >
                {sheetProgress}
              </small>
            )}
            {!loss && status}
          </div>
        )}
      </div>
    </Header>
  );
  return (
    <>
      {pinned ? heading && createPortal(identity, heading) : identity}
      {loss && (
        <header className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-normal">
          {status}
          {lost.length > 0 && <span>{lost.join(', ')} Lost</span>}
        </header>
      )}
      {!designationDuplicatesName && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs ${SHEET_TONE.muted}`}
        >
          <span className={SHEET_NUMBER} data-testid="record-sheet-designation">
            {designation}
          </span>
        </div>
      )}
    </>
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

function SideBadge({
  side,
  pinned,
  counted,
}: {
  readonly side: GameSide;
  readonly pinned: boolean;
  readonly counted: boolean;
}): React.ReactElement {
  const sides = useBattleSides();
  const names = useBattleSurface()?.finished?.sideNames;
  const [badge, dot] = sideBadgeClasses(side);
  return (
    <span
      className={`flex items-center gap-1 font-semibold ${pinned ? 'bg-transparent! text-xs' : 'rounded-full border px-2 py-px text-xs tracking-wider uppercase'} ${badge}`}
      data-testid="record-sheet-side-badge"
      title={lobbySideName(side, sides, names)}
      data-side={side}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {/* At narrow widths leave the side mark beside the row count.
          Keep the full name available to assistive technology and on hover. */}
      <bdi
        className={counted ? '@max-[132px]/sheet-identity:sr-only' : undefined}
      >
        {lobbySideName(side, sides, names)}
      </bdi>
    </span>
  );
}
