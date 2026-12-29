import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import { useBattleSurface } from './compactBattle/BattleSurface';
import {
  LOCATION_ROW,
  locationGrid,
  SHEET_DAMAGE_CHIP,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { RemainingPoints } from './RemainingPoints';

interface LocationStatusRowProps {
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
  const strike = destroyed && !finished;
  const hasStructure = structure !== undefined && maxStructure !== undefined;

  return (
    <div
      role="row"
      className={`${LOCATION_ROW} ${destroyed ? 'bg-tactical-danger/[0.06]' : ''}`}
      data-testid={`location-row-${location}`}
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
          {destroyed && (
            <span
              className={SHEET_DAMAGE_CHIP}
              data-testid={`location-destroyed-${location}`}
            >
              <span>DESTROYED</span>
              {finished && (
                <AppIcon
                  name="destroyed"
                  size="inline"
                  label="Location destroyed"
                  className="hidden"
                  data-sheet-loss=""
                />
              )}
            </span>
          )}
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
