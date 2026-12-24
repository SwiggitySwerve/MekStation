/**
 * One side of a match while its 'Mechs are chosen: a row per seat with its
 * 'Mech and pilot, and one control for the whole side. It knows only seats,
 * not the page around it.
 */
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';
import type { IUnitIndexEntry } from '@/services/core/types';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { pilotSkills } from './SeatPilotDialog';
import { SidePanel } from './SidePanel';

/** "Alpha 1", as the player and a screen reader name a seat. */
export const seatName = (row: IMatchRosterSeatRow): string =>
  `${row.sideLabel} ${row.seatNumber}`;

/** "400 Tons · 7,588 BV", without a value that is not known for every seat. */
function sideTotals(
  mechs: readonly (IUnitIndexEntry | undefined)[],
): string | undefined {
  const sum = (values: readonly (number | undefined)[]): number | undefined =>
    values.reduce<number | undefined>(
      (total, value) =>
        total === undefined || value === undefined ? undefined : total + value,
      0,
    );
  const tons = sum(mechs.map((mech) => mech?.tonnage));
  const value = sum(mechs.map((mech) => mech?.bv));
  if (tons === undefined) return undefined;
  return `${tons} Tons${value === undefined ? '' : ` · ${value.toLocaleString()} BV`}`;
}

/** Names the chosen 'Mech and opens the picker. */
function MechButton({
  label,
  name,
  invalid = false,
  onClick,
}: {
  readonly label: string;
  readonly name: string;
  readonly invalid?: boolean;
  readonly onClick: () => void;
}): React.ReactElement {
  return (
    <Button
      variant="secondary"
      aria-haspopup="dialog"
      aria-label={`${label}: ${name}`}
      className={`w-full !justify-between !px-2 ${invalid ? '!border-red-500' : ''}`}
      onClick={onClick}
    >
      <span className="line-clamp-2 min-w-0 text-left leading-tight">
        {name}
      </span>
      <AppIcon
        name="chevron-down"
        size="inline"
        aria-hidden="true"
        className="shrink-0"
      />
    </Button>
  );
}

export function SideRoster({
  rows,
  mechOf,
  mechName,
  refusals,
  onPickMech,
  onEditPilot,
}: {
  /** The seats of one side, at least one. */
  readonly rows: readonly [IMatchRosterSeatRow, ...IMatchRosterSeatRow[]];
  /** The catalog's entry for a seat's 'Mech, once it is known. */
  readonly mechOf: (unitRef: string) => IUnitIndexEntry | undefined;
  readonly mechName: (unitRef: string) => string;
  /** Why the server refused a seat's 'Mech, by seat. */
  readonly refusals: Readonly<Record<string, string>>;
  /** Asks for one 'Mech for these seats; the title says whose it is. */
  readonly onPickMech: (slotIds: readonly string[], title: string) => void;
  readonly onEditPilot: (slotId: string) => void;
}): React.ReactElement {
  const [{ side, sideLabel, unitRef }] = rows;
  const several = rows.length > 1;
  const alike = rows.every((row) => row.unitRef === unitRef);
  const wholeSide = `Every ${sideLabel} 'Mech`;
  return (
    <SidePanel
      name={sideLabel}
      battleSide={side}
      summary={sideTotals(rows.map((row) => mechOf(row.unitRef)))}
      control={
        several && (
          <div className="w-44 shrink-0 sm:w-60">
            <MechButton
              label={wholeSide}
              name={alike ? `All ${mechName(unitRef)}` : "Different 'Mechs"}
              onClick={() =>
                onPickMech(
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
          {/* On a phone the 'Mech is read in full and the pilot takes two lines. */}
          <div className="w-44 shrink-0 sm:w-auto sm:min-w-0 sm:flex-[6]">
            <MechButton
              label={`${seatName(row)} 'Mech`}
              name={mechName(row.unitRef)}
              invalid={refusals[row.slotId] !== undefined}
              onClick={() => onPickMech([row.slotId], `${seatName(row)} 'Mech`)}
            />
          </div>
          <Button
            variant="ghost"
            className="min-w-0 flex-[5] basis-0 !justify-start !px-2 max-sm:!py-0 max-sm:!pr-0 max-sm:!pl-1"
            aria-label={`${seatName(row)} Pilot: ${row.pilotName}, Gunnery ${row.gunnery}, Piloting ${row.piloting}`}
            onClick={() => onEditPilot(row.slotId)}
          >
            <span className="flex min-w-0 flex-col items-start text-left leading-[18px] sm:block">
              <span className="max-w-full [overflow-wrap:anywhere]">
                {row.pilotName}
              </span>{' '}
              <span className="whitespace-nowrap tabular-nums">
                <span className="max-sm:hidden">· </span>
                {pilotSkills(row.gunnery, row.piloting)}
              </span>
            </span>
            <AppIcon
              name="edit"
              size="inline"
              aria-hidden="true"
              className="ml-auto shrink-0"
            />
          </Button>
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
