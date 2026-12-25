/**
 * One side of a match while its units are chosen: a row per seat with its
 * unit and pilot, and one control for the whole side. It knows only seats,
 * not the page around it.
 */
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';

import { PilotButton, UnitButton } from './SeatUnitButtons';
import { SidePanel } from './SidePanel';
import { type ISeatUnit } from './useMechCatalog';

/** "Alpha 1", as the player and a screen reader name a seat. */
export const seatName = (row: IMatchRosterSeatRow): string =>
  `${row.sideLabel} ${row.seatNumber}`;

/** "400 Tons · 7,588 BV", without a value that is not known for every seat. */
function sideTotals(
  units: readonly (ISeatUnit | undefined)[],
): string | undefined {
  const sum = (values: readonly (number | undefined)[]): number | undefined =>
    values.reduce<number | undefined>(
      (total, value) =>
        total === undefined || value === undefined ? undefined : total + value,
      0,
    );
  const tons = sum(units.map((unit) => unit?.tonnage));
  const value = sum(units.map((unit) => unit?.bv));
  if (tons === undefined) return undefined;
  return `${tons} Tons${value === undefined ? '' : ` · ${value.toLocaleString()} BV`}`;
}

export function SideRoster({
  rows,
  unitOf,
  unitName,
  refusals,
  onPickUnit,
  onEditPilot,
}: {
  /** The seats of one side, at least one. */
  readonly rows: readonly [IMatchRosterSeatRow, ...IMatchRosterSeatRow[]];
  /** The weight and value of a seat's unit, once they are known. */
  readonly unitOf: (unitRef: string) => ISeatUnit | undefined;
  readonly unitName: (unitRef: string) => string;
  /** Why the server refused a seat's unit, by seat. */
  readonly refusals: Readonly<Record<string, string>>;
  /** Asks for one unit for these seats; the title says whose it is. */
  readonly onPickUnit: (slotIds: readonly string[], title: string) => void;
  readonly onEditPilot: (slotId: string) => void;
}): React.ReactElement {
  const [{ side, sideLabel, unitRef }] = rows;
  const several = rows.length > 1;
  const alike = rows.every((row) => row.unitRef === unitRef);
  const wholeSide = `Every ${sideLabel} Unit`;
  return (
    <SidePanel
      name={sideLabel}
      battleSide={side}
      summary={sideTotals(rows.map((row) => unitOf(row.unitRef)))}
      control={
        several && (
          <div className="w-44 shrink-0 sm:w-60">
            <UnitButton
              label={wholeSide}
              name={alike ? `All ${unitName(unitRef)}` : 'Different Units'}
              onClick={() =>
                onPickUnit(
                  rows.map((row) => row.slotId),
                  wholeSide,
                )
              }
            />
          </div>
        )
      }
    >
      {rows.map((row) => (
        <li
          key={row.slotId}
          data-slot-id={row.slotId}
          className="flex flex-wrap items-center gap-2 px-4 py-2"
        >
          {several && (
            <span className="text-text-theme-secondary w-4 shrink-0 text-sm tabular-nums">
              {row.seatNumber}
            </span>
          )}
          {/* On a phone the unit is read in full and the pilot takes two lines. */}
          <div className="w-44 shrink-0 sm:w-auto sm:min-w-0 sm:flex-[6]">
            <UnitButton
              label={`${seatName(row)} Unit`}
              name={unitName(row.unitRef)}
              invalid={refusals[row.slotId] !== undefined}
              onClick={() => onPickUnit([row.slotId], `${seatName(row)} Unit`)}
            />
          </div>
          <PilotButton
            seat={seatName(row)}
            pilotName={row.pilotName}
            gunnery={row.gunnery}
            piloting={row.piloting}
            onClick={() => onEditPilot(row.slotId)}
          />
          {refusals[row.slotId] && (
            <p role="alert" className="w-full text-sm text-red-400">
              {refusals[row.slotId]}
            </p>
          )}
        </li>
      ))}
    </SidePanel>
  );
}
