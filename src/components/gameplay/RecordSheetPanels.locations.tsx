import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  LOCATION_ROW,
  locationGrid,
  SHEET_COLUMN_LABEL,
  SHEET_DAMAGE_CHIP,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { RemainingPoints, remainingPointsLabel } from './RemainingPoints';

/** The pinned heading and row groups are shared by location and squad lists. */
export function ArmorTable({
  label,
  heading,
  hasRear = false,
  hasStructure = false,
  children,
}: {
  readonly label: string;
  readonly heading: React.ReactNode;
  readonly hasRear?: boolean;
  readonly hasStructure?: boolean;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      role="table"
      aria-label={label}
      className={`@container/armor overflow-hidden border-t ${SHEET_TONE.border}`}
    >
      <div role="rowgroup">
        <div
          role="row"
          className={`${locationGrid(hasRear, hasStructure)} ${LOCATION_ROW} border-b ${SHEET_TONE.border} ${SHEET_COLUMN_LABEL}`}
        >
          <span role="columnheader">{heading}</span>
          <span role="columnheader" className="text-right">
            Armor
          </span>
          {hasRear && (
            <span role="columnheader" className="text-right">
              Rear
            </span>
          )}
          {hasStructure && (
            <span role="columnheader" className="text-right">
              Structure
            </span>
          )}
        </div>
      </div>
      <div role="rowgroup" className={`divide-y ${SHEET_TONE.rowDivider}`}>
        {children}
      </div>
    </div>
  );
}

/** A trooper's armor or an aircraft's single structural integrity reading. */
export function ArmorReadingRow({
  label,
  testId,
  current,
  max,
  lost,
  compact,
}: {
  readonly label: string;
  readonly testId: string;
  readonly current: number;
  readonly max: number;
  readonly lost?: boolean;
  readonly compact: boolean;
}): React.ReactElement {
  const value = compact ? remainingPointsLabel(current, max) : undefined;
  return (
    <div
      role="row"
      className={`${locationGrid(false, false)} ${LOCATION_ROW} text-sm ${lost ? 'text-tactical-danger' : ''} ${lost && !compact ? 'bg-tactical-danger/10' : ''}`}
      data-testid={testId}
      data-lost={lost || undefined}
    >
      <span role="rowheader" title={lost ? 'Trooper lost' : undefined}>
        {label}
      </span>
      <span
        role="cell"
        className="text-right [&>span]:inline-block [&>span]:min-w-8"
        aria-label={value}
        title={value}
      >
        {lost && !compact ? (
          'Dead'
        ) : (
          <RemainingPoints
            current={current}
            max={max}
            overview={compact && lost ? 'lost' : undefined}
          />
        )}
      </span>
    </div>
  );
}

interface LocationStatusRowProps {
  compact?: boolean;
  location: string;
  /** Display label for `location`. */
  label: string;
  armor: number;
  maxArmor: number;
  /** Absent, with `maxStructure`, for a row that keeps armor alone. */
  structure?: number;
  maxStructure?: number;
  destroyed: boolean;
  rearArmor?: number;
  maxRearArmor?: number;
  /** The table has no rear column, so the row has no rear cell. */
  noRearColumn?: boolean;
  /**
   * Monotonic count of `DamageApplied` events this unit has absorbed at this
   * location. Each increment flashes the armor numbers for 400ms, then the
   * structure number for 400ms.
   *
   * The parent (`RecordSheetDisplay`) counts only the events of the unit
   * it shows, so damage to another unit does not animate.
   */
  damageHitCount?: number;
}

export function LocationStatusRow({
  compact = false,
  location,
  label,
  armor,
  maxArmor,
  structure,
  maxStructure,
  destroyed,
  rearArmor,
  maxRearArmor,
  noRearColumn = false,
  damageHitCount = 0,
}: LocationStatusRowProps): React.ReactElement {
  const finished = useBattleSurface()?.finished;
  const strike = destroyed && !finished && !compact;
  const hasStructure = structure !== undefined && maxStructure !== undefined;

  return (
    <div
      role="row"
      className={`${LOCATION_ROW} ${destroyed && !compact ? 'bg-tactical-danger/[0.06]' : ''}`}
      data-testid={`location-row-${location}`}
      data-lost={destroyed || undefined}
    >
      <div
        className={`${locationGrid(!noRearColumn, hasStructure)} ${strike ? 'opacity-60 [&>[role=cell]]:line-through' : ''}`}
      >
        <span
          role="rowheader"
          className={`flex min-w-0 flex-wrap items-baseline gap-x-1 text-sm font-normal ${SHEET_TONE.text}`}
        >
          <span
            className={`min-w-0 break-words ${strike ? 'line-through' : ''}`}
          >
            {label}
          </span>
          {destroyed &&
            (compact ? (
              <AppIcon
                name="destroyed"
                size="inline"
                label="Location destroyed"
                className="text-tactical-danger self-center"
                data-testid={`location-destroyed-${location}`}
              />
            ) : (
              <span
                className={SHEET_DAMAGE_CHIP}
                data-testid={`location-destroyed-${location}`}
              >
                DESTROYED
              </span>
            ))}
        </span>
        <span
          role="cell"
          className="text-right text-sm"
          data-testid={`location-armor-${location}`}
        >
          <RemainingPoints
            current={armor}
            max={maxArmor}
            flashCount={damageHitCount}
          />
        </span>
        {rearArmor !== undefined && maxRearArmor !== undefined ? (
          <span
            role="cell"
            className="text-right text-sm"
            data-testid={`location-armor-${location}_rear`}
          >
            <RemainingPoints
              current={rearArmor}
              max={maxRearArmor}
              flashCount={damageHitCount}
            />
          </span>
        ) : noRearColumn ? null : (
          <span
            role="cell"
            aria-label="No rear armor"
            className={`text-right text-sm ${SHEET_TONE.muted}`}
          >
            –
          </span>
        )}
        {hasStructure && (
          <span
            role="cell"
            className="text-right text-sm"
            data-testid={`location-structure-${location}`}
          >
            <RemainingPoints
              current={structure}
              max={maxStructure}
              flashCount={damageHitCount}
              flashDelayMs={400}
            />
          </span>
        )}
      </div>
    </div>
  );
}
