/**
 * One side of a match while its units are chosen: a row per seat with its
 * unit and pilot, and one control for the whole side. It knows only seats,
 * not the page around it.
 */
import type { SeatPlayer } from '@/lib/multiplayer/client/matchDraft';
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';

import { Select } from '@/components/ui';

import { PilotButton, UnitButton } from './SeatUnitButtons';
import { SidePanel } from './SidePanel';
import { type ISeatUnit } from './useMechCatalog';

/** "Alpha 1", as the player and a screen reader name a seat. */
export const seatName = (row: IMatchRosterSeatRow): string =>
  `${row.sideLabel} ${row.seatNumber}`;

/** What the values add up to; nothing while one of them is not known. */
export const sumOfKnown = (
  values: readonly (number | undefined)[],
): number | undefined =>
  values.reduce<number | undefined>(
    (total, value) =>
      total === undefined || value === undefined ? undefined : total + value,
    0,
  );

/** "400 Tons · 7,588 BV", without a value that is not known for every seat. */
function sideTotals(
  units: readonly (ISeatUnit | undefined)[],
): string | undefined {
  const tons = sumOfKnown(units.map((unit) => unit?.tonnage));
  const value = sumOfKnown(units.map((unit) => unit?.bv));
  if (tons === undefined) return undefined;
  return `${tons} Tons${value === undefined ? '' : ` · ${value.toLocaleString()} BV`}`;
}

const PLAYER_OPTIONS: readonly {
  readonly value: SeatPlayer;
  readonly label: string;
}[] = [
  { value: 'invite', label: 'Invite' },
  { value: 'here', label: 'This Computer' },
  { value: 'computer', label: 'The Computer' },
];

export function SideRoster({
  rows,
  unitOf,
  unitName,
  refusals,
  onPickUnit,
  onEditPilot,
  playerOf,
  onChoosePlayer,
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
  readonly playerOf: (slotId: string) => SeatPlayer;
  readonly onChoosePlayer: (slotId: string, player: SeatPlayer) => void;
}): React.ReactElement {
  const [{ side, sideLabel, unitRef }] = rows;
  const several = rows.length > 1;
  const alike = rows.every((row) => row.unitRef === unitRef);
  const wholeSide = `Every ${sideLabel} Unit`;
  const playerSelect = (row: IMatchRosterSeatRow) => (
    <Select
      variant="compact"
      aria-label={`${seatName(row)} Player`}
      value={playerOf(row.slotId)}
      onChange={(event) =>
        onChoosePlayer(row.slotId, event.target.value as SeatPlayer)
      }
      options={PLAYER_OPTIONS}
    />
  );
  return (
    <SidePanel
      name={sideLabel}
      battleSide={side}
      summary={sideTotals(rows.map((row) => unitOf(row.unitRef)))}
      control={
        several ? (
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
        ) : (
          // One seat: who plays it stands beside the name of the side.
          <div className="w-40 shrink-0">{playerSelect(rows[0])}</div>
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
          {several && <div className="w-full pl-6">{playerSelect(row)}</div>}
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
