/**
 * Section pieces of the friendly gameplay record sheet: the accent
 * section heading, the armor/structure location table (with an aircraft's
 * Structural Integrity as its final row), the weapon table and pilot abilities.
 */
import React, { useContext } from 'react';

import type { IPilotSpaSummary, IWeaponStatus } from '@/types/gameplay';

import type { RecordSheetLocationProjection } from './recordSheetLiveFacts';
import type { WeaponNameMode } from './weaponDisplayName';

import { SheetHosts } from './compactBattle/SheetNavigation';
import { damagedLocation } from './recordSheet.helpers';
import {
  ArmorReadingRow,
  ArmorTable,
  LocationStatusRow,
} from './RecordSheetPanels.locations';
import {
  SHEET_COLUMN_LABEL,
  SHEET_LABEL,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';
import { WeaponRow } from './WeaponRow';
import weaponStyles from './WeaponRow.module.css';

/**
 * Small-caps section label with the amber accent tick. An optional
 * `aside` sits on the right edge (e.g. the heat-sink count) outside the
 * heading text so the heading's accessible name stays the section name.
 */
export function SheetHeading({
  children,
  aside,
  className = '',
}: {
  readonly children: React.ReactNode;
  readonly aside?: React.ReactNode;
  readonly className?: string;
}): React.ReactElement {
  return (
    <div className={`mb-1 flex items-center gap-2 ${className}`}>
      <span
        aria-hidden="true"
        className="bg-tactical-primary h-2.5 w-[3px] shrink-0 rounded-full"
      />
      <h3 className={SHEET_LABEL}>{children}</h3>
      {aside && (
        <span className={`ml-auto text-xs ${SHEET_NUMBER} ${SHEET_TONE.muted}`}>
          {aside}
        </span>
      )}
    </div>
  );
}

export function LocationRows({
  locations,
  damageHitsByLocation,
}: {
  readonly locations: RecordSheetLocationProjection;
  readonly damageHitsByLocation: Record<string, number>;
}): React.ReactElement {
  const pinned = useContext(SheetHosts);
  if (locations.status === 'unavailable') {
    return (
      <p
        className={`text-xs italic ${SHEET_TONE.muted}`}
        data-testid="armor-structure-unavailable"
        data-reason={locations.reason}
        data-family={
          locations.reason === 'family' ? locations.family : undefined
        }
      >
        {locations.reason === 'family'
          ? 'Location armor is not shown on this sheet for this unit type.'
          : 'Armor and structure maximums are not available for this unit.'}
      </p>
    );
  }
  // A vehicle's rear is a location of its own, so it has no rear column.
  const hasRear = locations.rows.some((row) => row.rearArmor !== undefined);
  const hasStructure = locations.rows.some(
    (row) => row.structure !== undefined,
  );
  const integrity = locations.structuralIntegrity;
  // Keep the standalone sheet in construction order. Stable sorting preserves
  // that order within each group without changing the shared projection.
  const rows = pinned
    ? [...locations.rows].sort(
        (a, b) => Number(damagedLocation(b)) - Number(damagedLocation(a)),
      )
    : locations.rows;
  return (
    <ArmorTable
      label={
        hasStructure ? 'Armor and structure by location' : 'Armor by location'
      }
      heading={
        <>
          Loc<span className="@max-[14rem]/armor:sr-only">ation</span>
        </>
      }
      hasRear={hasRear}
      hasStructure={hasStructure}
    >
      {rows.map((loc) => (
        <LocationStatusRow
          key={loc.location}
          {...loc}
          compact={!!pinned}
          noRearColumn={!hasRear}
          damageHitCount={damageHitsByLocation[loc.location] ?? 0}
        />
      ))}
      {integrity && (
        <ArmorReadingRow
          label="Structural Integrity"
          testId="structural-integrity"
          current={integrity.current}
          max={integrity.max}
          compact={!!pinned}
        />
      )}
    </ArmorTable>
  );
}

export function SpecialPilotAbilitiesSection({
  spas,
}: {
  readonly spas: readonly IPilotSpaSummary[] | undefined;
}): React.ReactElement {
  return (
    <div className="mt-3" data-testid="spa-section">
      <SheetHeading
        aside={!spas?.length && <span data-testid="spa-empty">None</span>}
      >
        Special Pilot Abilities
      </SheetHeading>
      {spas && spas.length > 0 ? (
        <ul
          className={`overflow-hidden border-t ${SHEET_TONE.border} divide-y ${SHEET_TONE.rowDivider}`}
          data-testid="spa-list"
        >
          {spas.map((spa) => (
            <li
              key={spa.id}
              className="px-2 py-2"
              data-testid={`spa-row-${spa.id}`}
              title={spa.description}
            >
              <span
                className={`block text-sm font-normal ${SHEET_TONE.textStrong}`}
                data-testid={`spa-label-${spa.id}`}
              >
                {spa.displayLabel}
              </span>
              <span
                className={`mt-0.5 block text-xs leading-snug ${SHEET_TONE.muted}`}
                data-testid={`spa-description-${spa.id}`}
              >
                {spa.description}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Keep the full list mounted across tabs so live damage stays with each mount. */
export function WeaponTable({
  weapons,
  names,
  isQuad,
  hidden,
}: {
  readonly weapons: readonly IWeaponStatus[];
  readonly names?: WeaponNameMode;
  readonly isQuad?: boolean;
  readonly hidden: boolean;
}): React.ReactElement {
  return (
    <div
      className={`mt-3 ${weaponStyles.section}`}
      hidden={hidden}
      data-testid="weapons-section"
      data-compact-names={names === 'compact' || undefined}
      data-full-names={names === 'full' || undefined}
      tabIndex={-1}
    >
      {!names && <SheetHeading>Weapons</SheetHeading>}
      {weapons.length ? (
        <div
          role="table"
          aria-label="Weapons"
          className={`${weaponStyles.table} border-t ${SHEET_TONE.border} divide-y ${SHEET_TONE.rowDivider}`}
        >
          <div
            role="row"
            data-weapon-headings
            className={`${weaponStyles.headings} ${SHEET_COLUMN_LABEL}`}
          >
            <span role="columnheader">Weapon</span>
            <span role="columnheader" aria-label="Location" title="Location">
              Loc
            </span>
            <span role="columnheader">Heat</span>
            <span role="columnheader" aria-label="Damage" title="Damage">
              Dmg
            </span>
            <span
              role="columnheader"
              aria-label="Short, medium and long range"
              title="Short, medium and long range in hexes"
            >
              Range
            </span>
          </div>
          {weapons.map((weapon) => (
            <WeaponRow
              key={weapon.id}
              weapon={weapon}
              names={names}
              isQuad={isQuad}
            />
          ))}
        </div>
      ) : (
        <p className={`text-xs ${SHEET_TONE.muted}`}>No weapons</p>
      )}
    </div>
  );
}
