/**
 * One side of a match while its 'Mechs are chosen: a row per seat with its
 * 'Mech and pilot, and one control for the whole side. It knows only seats,
 * not the page around it.
 */
import type { IMatchRosterSeatRow } from '@/lib/multiplayer/matchRoster';

import { Button, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { MATCH_ROSTER_UNIT_OPTIONS } from '@/lib/multiplayer/matchRoster';

import { pilotSkills } from './SeatPilotDialog';
import { SidePanel } from './SidePanel';

const MECHS = MATCH_ROSTER_UNIT_OPTIONS.map(({ unitRef, unitName }) => ({
  value: unitRef,
  label: unitName,
}));
const ALL_MECHS = MECHS.map(({ value, label }) => ({
  value,
  label: `All ${label}`,
}));
const MIXED = { value: '', label: "Different 'Mechs", disabled: true };

/** "Alpha 1", as the player and a screen reader name a seat. */
export const seatName = (row: IMatchRosterSeatRow): string =>
  `${row.sideLabel} ${row.seatNumber}`;

export function SideRoster({
  rows,
  onUnits,
  onEditPilot,
}: {
  /** The seats of one side, at least one. */
  readonly rows: readonly [IMatchRosterSeatRow, ...IMatchRosterSeatRow[]];
  /** Gives these seats one 'Mech. */
  readonly onUnits: (slotIds: readonly string[], unitRef: string) => void;
  readonly onEditPilot: (slotId: string) => void;
}): React.ReactElement {
  const [{ side, sideLabel, unitRef }] = rows;
  const several = rows.length > 1;
  const alike = rows.every((row) => row.unitRef === unitRef);
  return (
    <SidePanel
      name={sideLabel}
      battleSide={side}
      control={
        several && (
          <div className="w-52">
            <Select
              aria-label={`Every ${sideLabel} 'Mech`}
              variant="compact"
              value={alike ? unitRef : MIXED.value}
              onChange={(e) =>
                onUnits(
                  rows.map((row) => row.slotId),
                  e.target.value,
                )
              }
              options={alike ? ALL_MECHS : [MIXED, ...ALL_MECHS]}
            />
          </div>
        )
      }
    >
      {rows.map((row) => (
        <li
          key={row.slotId}
          data-slot-id={row.slotId}
          className="flex items-center gap-2 px-4 py-2"
        >
          {several && (
            <span className="text-text-theme-secondary w-4 shrink-0 text-sm tabular-nums">
              {row.seatNumber}
            </span>
          )}
          {/* On a phone the 'Mech is read in full and the pilot takes two lines. */}
          <div className="w-44 shrink-0 sm:w-auto sm:min-w-0 sm:flex-[6]">
            <Select
              aria-label={`${seatName(row)} 'Mech`}
              variant="compact"
              value={row.unitRef}
              onChange={(e) => onUnits([row.slotId], e.target.value)}
              options={MECHS}
            />
          </div>
          <Button
            variant="ghost"
            className="min-w-0 flex-[5] basis-0 !justify-start !px-2 max-sm:!py-0 max-sm:!pr-0 max-sm:!pl-1"
            aria-label={`${seatName(row)} Pilot: ${row.pilotName}, Gunnery ${row.gunnery}, Piloting ${row.piloting}`}
            onClick={() => onEditPilot(row.slotId)}
          >
            <span className="flex min-w-0 flex-col items-start text-left leading-[18px] sm:flex-row sm:items-baseline sm:gap-1">
              <span className="max-w-full min-w-0 [overflow-wrap:anywhere]">
                {row.pilotName}
              </span>
              <span className="shrink-0 tabular-nums">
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
        </li>
      ))}
    </SidePanel>
  );
}
