/**
 * Identity header of the friendly gameplay record sheet: unit name, side
 * badge, destroyed state and the designation · chassis · tonnage line.
 */
import React from 'react';

import { GameSide } from '@/types/gameplay';

import { useBattleSides } from './battleSidesContext';
import {
  SHEET_DAMAGE_CHIP,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { EXTRA_SIDE_LOOKS, isExtraSide, sideName } from './sideLook';

// Kebab-slug form used to detect when a designation/chassis field is just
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
  side,
  tonnage,
  chassis,
}: {
  readonly unitName: string;
  readonly designation: string;
  readonly destroyed: boolean;
  readonly side: GameSide | undefined;
  readonly tonnage: number | undefined;
  readonly chassis: string | undefined;
}): React.ReactElement {
  const designationDuplicatesName =
    toIdentitySlug(designation) === toIdentitySlug(unitName);
  const chassisDuplicatesName =
    chassis !== undefined &&
    toIdentitySlug(chassis) === toIdentitySlug(unitName);
  const metaItems: React.ReactElement[] = [];
  if (!designationDuplicatesName) {
    metaItems.push(
      <span
        key="designation"
        className={SHEET_NUMBER}
        data-testid="record-sheet-designation"
      >
        {designation}
      </span>,
    );
  }
  if (chassis && !chassisDuplicatesName) {
    metaItems.push(
      <span key="chassis" data-testid="record-sheet-chassis">
        {chassis}
      </span>,
    );
  }
  if (tonnage !== undefined) {
    metaItems.push(
      <span
        key="tonnage"
        className={SHEET_NUMBER}
        data-testid="record-sheet-tonnage"
      >
        {tonnage} tons
      </span>,
    );
  }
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
            {destroyed && (
              <span
                className={SHEET_DAMAGE_CHIP}
                data-testid="record-sheet-destroyed"
              >
                DESTROYED
              </span>
            )}
          </div>
        )}
      </div>
      {metaItems.length > 0 && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${SHEET_TONE.muted}`}
        >
          {metaItems.map((item, index) => (
            <React.Fragment key={item.key}>
              {index > 0 && (
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
              )}
              {item}
            </React.Fragment>
          ))}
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
  const [badge, dot] = sideBadgeClasses(side);
  return (
    <span
      className={`flex items-center gap-1 rounded-full border px-2 py-px text-[10px] font-semibold tracking-wider uppercase ${badge}`}
      data-testid="record-sheet-side-badge"
      data-side={side}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {sideName(side, sides)}
    </span>
  );
}
