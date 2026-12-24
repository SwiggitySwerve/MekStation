/**
 * The custom half of the hosted match roster: one group per seat, each with a
 * typed pilot or one of the player's saved pilots.
 */

import { useEffect, useState } from 'react';

import type {
  IMatchCustomRosterSeatInput,
  IMatchCustomRosterSeatRow,
} from '@/lib/multiplayer/matchRosterPresets';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { IPilot } from '@/types/pilot';

import { isAvailableForAssignment } from '@/components/force/PilotSelector';
import { comparePilotsByGunnery } from '@/components/gameplay/PilotPicker';
import { Input, Select } from '@/components/ui';
import {
  buildCustomRosterSeatRows,
  MATCH_ROSTER_UNIT_OPTIONS,
} from '@/lib/multiplayer/matchRosterPresets';
import { usePilotSelector } from '@/stores/usePilotStore';

type CustomRosterInputs = Record<string, Partial<IMatchCustomRosterSeatInput>>;

const SKILL_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((skill) => ({
  value: String(skill),
  label: String(skill),
}));

export interface ICustomRoster {
  readonly rows: readonly IMatchCustomRosterSeatRow[];
  readonly seatInputs: CustomRosterInputs;
  readonly savedPilots: readonly IPilot[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly updateSeat: (
    slotId: string,
    patch: Partial<IMatchCustomRosterSeatInput>,
  ) => void;
  readonly chooseSavedPilot: (slotId: string, pilotId: string) => void;
  /** Free the pilots of seats the next layout lacks. */
  readonly freeRemovedSeats: (next: TeamLayout) => void;
}

/**
 * Seat state for a custom roster. Saved pilots load while `active`. The
 * returned `seatInputs` are the typed fields plus each seat's chosen pilot;
 * a chosen pilot who is no longer offered leaves the seat typed.
 */
export function useCustomRoster(
  layout: TeamLayout,
  active: boolean,
): ICustomRoster {
  const [typedInputs, setTypedInputs] = useState<CustomRosterInputs>({});
  const [savedPilotIds, setSavedPilotIds] = useState<Record<string, string>>(
    {},
  );
  const pilots = usePilotSelector((state) => state.pilots);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const loading = usePilotSelector((state) => state.isLoading);
  const error = usePilotSelector((state) => state.error);
  useEffect(() => {
    if (active) void loadPilots();
  }, [active, loadPilots]);

  const savedPilots = pilots
    .filter(isAvailableForAssignment)
    .sort(comparePilotsByGunnery);
  const seatInputs: CustomRosterInputs = { ...typedInputs };
  for (const [slotId, pilotId] of Object.entries(savedPilotIds)) {
    seatInputs[slotId] = {
      ...seatInputs[slotId],
      savedPilot: savedPilots.find((pilot) => pilot.id === pilotId),
    };
  }

  const updateSeat = (
    slotId: string,
    patch: Partial<IMatchCustomRosterSeatInput>,
  ): void => {
    setTypedInputs((current) => ({
      ...current,
      [slotId]: { ...current[slotId], ...patch },
    }));
  };
  const chooseSavedPilot = (slotId: string, pilotId: string): void => {
    setSavedPilotIds((current) => ({ ...current, [slotId]: pilotId }));
  };
  const freeRemovedSeats = (next: TeamLayout): void => {
    const slotIds = new Set(
      buildCustomRosterSeatRows(next).map((row) => row.slotId),
    );
    setSavedPilotIds((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([slotId]) => slotIds.has(slotId)),
      ),
    );
  };

  return {
    rows: buildCustomRosterSeatRows(layout, seatInputs),
    seatInputs,
    savedPilots,
    loading,
    error,
    updateSeat,
    chooseSavedPilot,
    freeRemovedSeats,
  };
}

/** One seat: its 'Mech, its pilot's name and skills. */
function SeatFields({
  row,
  roster,
}: {
  readonly row: IMatchCustomRosterSeatRow;
  readonly roster: ICustomRoster;
}): React.ReactElement {
  const { rows, savedPilots, updateSeat, chooseSavedPilot } = roster;
  const { slotId, savedPilot } = row;
  const seat = `${row.sideLabel} ${row.seatNumber}`;
  const field = (name: string) => ({
    id: `cm-custom-${slotId}-${name}`,
    label: name,
    // The visible word plus the seat, which a screen reader cannot see.
    'aria-label': `${seat} ${name}`,
    variant: 'compact' as const,
  });
  const taken = new Set(
    rows.flatMap((other) =>
      other.slotId !== slotId && other.savedPilot ? [other.savedPilot.id] : [],
    ),
  );
  return (
    <div role="group" aria-label={seat} className="py-3">
      <h4 className="text-text-theme-primary mb-1 text-sm font-medium">
        {seat}
      </h4>
      <div className="grid grid-cols-4 gap-x-3 gap-y-2">
        <div className="col-span-4">
          <Select
            {...field("'Mech")}
            value={row.unitRef}
            onChange={(e) => updateSeat(slotId, { unitRef: e.target.value })}
            options={MATCH_ROSTER_UNIT_OPTIONS.map((option) => ({
              value: option.unitRef,
              label: option.unitName,
            }))}
          />
        </div>
        {savedPilots.length > 0 && (
          <div className="col-span-4">
            <Select
              {...field('Saved Pilot')}
              value={savedPilot?.id ?? ''}
              onChange={(e) => chooseSavedPilot(slotId, e.target.value)}
            >
              <option value="">Typed Pilot</option>
              {savedPilots.map((pilot) => (
                <option
                  key={pilot.id}
                  value={pilot.id}
                  disabled={taken.has(pilot.id)}
                >
                  {`${pilot.name} (${pilot.skills.gunnery}/${pilot.skills.piloting})${taken.has(pilot.id) ? ' (Seat Taken)' : ''}`}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div className="col-span-2">
          <Input
            {...field('Pilot')}
            type="text"
            value={row.pilotName}
            readOnly={savedPilot !== undefined}
            onChange={(e) => updateSeat(slotId, { pilotName: e.target.value })}
            maxLength={64}
          />
        </div>
        <Select
          {...field('Gunnery')}
          value={row.gunnery}
          disabled={savedPilot !== undefined}
          onChange={(e) =>
            updateSeat(slotId, { gunnery: Number(e.target.value) })
          }
          options={SKILL_OPTIONS}
        />
        <Select
          {...field('Piloting')}
          value={row.piloting}
          disabled={savedPilot !== undefined}
          onChange={(e) =>
            updateSeat(slotId, { piloting: Number(e.target.value) })
          }
          options={SKILL_OPTIONS}
        />
      </div>
    </div>
  );
}

/** The seats of a custom roster, with a hint when no pilot can be chosen. */
export function CustomRosterFields({
  roster,
}: {
  readonly roster: ICustomRoster;
}): React.ReactElement {
  return (
    <div className="divide-border-theme-subtle divide-y">
      {roster.savedPilots.length === 0 && (
        <p className="text-text-theme-secondary pb-3 text-xs">
          {roster.loading
            ? 'Loading saved pilots…'
            : roster.error
              ? 'Saved pilots could not be loaded. Type each pilot below.'
              : 'No saved pilots are available. Type each pilot below.'}
        </p>
      )}
      {roster.rows.map((row) => (
        <SeatFields key={row.slotId} row={row} roster={roster} />
      ))}
    </div>
  );
}
