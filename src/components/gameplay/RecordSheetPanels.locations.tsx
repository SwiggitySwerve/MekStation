import React from 'react';

import { ArmorPipRail } from './ArmorPipRail';
import { LOCATION_NAMES, getStatusColor } from './recordSheet.helpers';
import {
  locationGrid,
  SHEET_DAMAGE_CHIP,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';

// =============================================================================
// Location Status Row
// =============================================================================

interface LocationStatusRowProps {
  location: string;
  /** Display label; defaults to the biped name for `location`. */
  label?: string;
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
   * Each increment triggers a sequential animation — armor rail
   * flashes first (0ms delay, 400ms flash), then the structure rail
   * flashes when the armor flash completes (400ms delay, 400ms flash)
   * so total animation time stays under the 900ms spec budget.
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
  const displayName = label ?? (LOCATION_NAMES[location] || location);
  const armorColor = getStatusColor(armor, maxArmor);
  const hasStructure = structure !== undefined && maxStructure !== undefined;
  const rearArmorColor =
    rearArmor !== undefined && maxRearArmor !== undefined
      ? getStatusColor(rearArmor, maxRearArmor)
      : '';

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
          <span className="min-w-0 break-words">{displayName}</span>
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
          className={`text-right text-[13px] ${SHEET_NUMBER} ${armorColor}`}
          data-testid={`location-armor-${location}`}
        >
          {armor}/{maxArmor}
        </span>
        {rearArmor !== undefined && maxRearArmor !== undefined ? (
          <span
            role="cell"
            className={`text-right text-[13px] ${SHEET_NUMBER} ${rearArmorColor}`}
            data-testid={`location-armor-${location}_rear`}
          >
            {rearArmor}/{maxRearArmor}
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
            className={`text-right text-[13px] ${SHEET_NUMBER} ${getStatusColor(structure, maxStructure)}`}
            data-testid={`location-structure-${location}`}
          >
            {structure}/{maxStructure}
          </span>
        )}
      </div>

      {/*
        Per § 5.1 the panel renders armor pips for every location so
        players can see remaining protection at a glance without
        parsing numbers. The pips repeat the row's cells, so they are
        hidden from assistive technology and the cells carry the data.
      */}
      <div
        aria-hidden="true"
        className="mt-1 flex flex-col gap-0.5"
        data-testid={`location-pips-${location}`}
      >
        {/*
          Per task 2.4: armor rail flashes first on a DamageApplied
          hit (0ms delay), then the structure rail flashes 400ms
          later. Total animation time is 400ms (armor) + 400ms
          (structure) = 800ms, inside the 900ms spec budget. The
          rear-armor rail shares the armor flash window because
          rear damage is still "armor" damage for animation purposes
          (structure comes after all armor is depleted).
        */}
        <ArmorPipRail
          label="AR"
          current={armor}
          max={maxArmor}
          destroyed={destroyed}
          kind="armor"
          testId={`armor-pips-${location}`}
          flashCount={damageHitCount}
          flashDelayMs={0}
        />
        {rearArmor !== undefined && maxRearArmor !== undefined && (
          <ArmorPipRail
            label="RR"
            current={rearArmor}
            max={maxRearArmor}
            destroyed={destroyed}
            kind="armor"
            testId={`armor-pips-${location}_rear`}
            flashCount={damageHitCount}
            flashDelayMs={0}
          />
        )}
        {hasStructure && (
          <ArmorPipRail
            label="IS"
            current={structure}
            max={maxStructure}
            destroyed={destroyed}
            kind="structure"
            testId={`structure-pips-${location}`}
            flashCount={damageHitCount}
            flashDelayMs={400}
          />
        )}
      </div>
    </div>
  );
}
