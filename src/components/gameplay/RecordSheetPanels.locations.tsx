import React from 'react';

import {
  locationGrid,
  SHEET_DAMAGE_CHIP,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { RemainingPoints } from './RemainingPoints';

// =============================================================================
// Location Status Row
// =============================================================================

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
   * Per `add-damage-feedback-ui` task 2.4: monotonic count of
   * `DamageApplied` events this unit has absorbed at this location.
   * Each increment flashes the armor numbers for 400ms, then the
   * structure number for 400ms.
   *
   * Per spec scenario "Unselected unit's damage does not animate" the
   * parent (`RecordSheetDisplay`) only passes a non-zero count for
   * the currently-selected unit — unselected units see no counter
   * increment because the parent keys the projection by unitId.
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
  const hasStructure = structure !== undefined && maxStructure !== undefined;

  return (
    <div
      role="row"
      className={`px-2.5 py-1.5 ${destroyed ? 'bg-[#ff7a66]/[0.06]' : ''}`}
      data-testid={`location-row-${location}`}
    >
      <div
        className={`${locationGrid(!noRearColumn, hasStructure)} ${destroyed ? 'line-through opacity-60' : ''}`}
      >
        <span
          role="rowheader"
          className={`flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-[13px] font-medium ${SHEET_TONE.text}`}
        >
          <span className="min-w-0 break-words">{label}</span>
          {destroyed && (
            <span
              className={`${SHEET_DAMAGE_CHIP} no-underline`}
              data-testid={`location-destroyed-${location}`}
            >
              DESTROYED
            </span>
          )}
        </span>
        <span
          role="cell"
          className="text-right text-[13px]"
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
            className="text-right text-[13px]"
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
            className={`text-right text-[13px] ${SHEET_TONE.muted}`}
          >
            –
          </span>
        )}
        {hasStructure && (
          <span
            role="cell"
            className="text-right text-[13px]"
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
