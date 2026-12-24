/**
 * The custom half of the hosted match roster: one card per seat, each with a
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
import {
  buildCustomRosterSeatRows,
  MATCH_ROSTER_UNIT_OPTIONS,
} from '@/lib/multiplayer/matchRosterPresets';
import { usePilotSelector } from '@/stores/usePilotStore';

type CustomRosterInputs = Record<string, Partial<IMatchCustomRosterSeatInput>>;

const SKILL_OPTIONS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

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

/** The seat cards of a custom roster, with a hint when no pilot can be chosen. */
export function CustomRosterFields({
  roster,
}: {
  readonly roster: ICustomRoster;
}): React.ReactElement {
  const { rows, savedPilots, updateSeat, chooseSavedPilot } = roster;
  const takenPilotIds = new Set(rows.map((row) => row.savedPilot?.id));

  return (
    <div className="space-y-3">
      {savedPilots.length === 0 && (
        <p className="text-text-theme-secondary text-xs">
          {roster.loading
            ? 'Loading saved pilots…'
            : roster.error
              ? 'Saved pilots could not be loaded. Type each pilot below.'
              : 'No saved pilots are available. Type each pilot below.'}
        </p>
      )}
      {rows.map((row) => (
        <div
          key={row.slotId}
          className="border-border-theme-subtle bg-surface-deep/70 rounded border p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-text-theme-primary text-sm font-medium">
              {row.sideLabel} #{row.seatNumber}
            </div>
            <div className="text-text-theme-secondary text-xs">
              {row.side === 'player' ? 'Player side' : 'Opponent side'}
            </div>
          </div>
          {savedPilots.length > 0 && (
            <div className="mb-3">
              <label
                htmlFor={`cm-custom-${row.slotId}-savedPilot`}
                className="text-text-theme-secondary block text-xs font-medium tracking-wide uppercase"
              >
                {row.sideLabel} #{row.seatNumber} Saved Pilot
              </label>
              <select
                id={`cm-custom-${row.slotId}-savedPilot`}
                value={row.savedPilot?.id ?? ''}
                onChange={(e) => chooseSavedPilot(row.slotId, e.target.value)}
                className="border-border-theme bg-surface-deep text-text-theme-primary mt-1 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                <option value="">Typed Pilot</option>
                {savedPilots.map((pilot) => {
                  const taken =
                    takenPilotIds.has(pilot.id) &&
                    pilot.id !== row.savedPilot?.id;
                  return (
                    <option key={pilot.id} value={pilot.id} disabled={taken}>
                      {`${pilot.name} (${pilot.skills.gunnery}/${pilot.skills.piloting})${taken ? ' (Seat Taken)' : ''}`}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label
                htmlFor={`cm-custom-${row.slotId}-unit`}
                className="text-text-theme-secondary block text-xs font-medium tracking-wide uppercase"
              >
                {row.sideLabel} #{row.seatNumber} unit
              </label>
              <select
                id={`cm-custom-${row.slotId}-unit`}
                value={row.unitRef}
                onChange={(e) =>
                  updateSeat(row.slotId, {
                    unitRef: e.target.value,
                  })
                }
                className="border-border-theme bg-surface-deep text-text-theme-primary mt-1 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                {MATCH_ROSTER_UNIT_OPTIONS.map((option) => (
                  <option key={option.unitRef} value={option.unitRef}>
                    {option.unitName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor={`cm-custom-${row.slotId}-pilot`}
                className="text-text-theme-secondary block text-xs font-medium tracking-wide uppercase"
              >
                {row.sideLabel} #{row.seatNumber} pilot
              </label>
              <input
                id={`cm-custom-${row.slotId}-pilot`}
                type="text"
                value={row.pilotName}
                readOnly={row.savedPilot !== undefined}
                onChange={(e) =>
                  updateSeat(row.slotId, {
                    pilotName: e.target.value,
                  })
                }
                maxLength={64}
                className="border-border-theme bg-surface-deep text-text-theme-primary mt-1 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor={`cm-custom-${row.slotId}-gunnery`}
                className="text-text-theme-secondary block text-xs font-medium tracking-wide uppercase"
              >
                {row.sideLabel} #{row.seatNumber} gunnery
              </label>
              <select
                id={`cm-custom-${row.slotId}-gunnery`}
                value={row.gunnery}
                disabled={row.savedPilot !== undefined}
                onChange={(e) =>
                  updateSeat(row.slotId, {
                    gunnery: Number(e.target.value),
                  })
                }
                className="border-border-theme bg-surface-deep text-text-theme-primary mt-1 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                {SKILL_OPTIONS.map((skill) => (
                  <option key={skill} value={skill}>
                    {skill}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor={`cm-custom-${row.slotId}-piloting`}
                className="text-text-theme-secondary block text-xs font-medium tracking-wide uppercase"
              >
                {row.sideLabel} #{row.seatNumber} piloting
              </label>
              <select
                id={`cm-custom-${row.slotId}-piloting`}
                value={row.piloting}
                disabled={row.savedPilot !== undefined}
                onChange={(e) =>
                  updateSeat(row.slotId, {
                    piloting: Number(e.target.value),
                  })
                }
                className="border-border-theme bg-surface-deep text-text-theme-primary mt-1 w-full rounded border px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              >
                {SKILL_OPTIONS.map((skill) => (
                  <option key={skill} value={skill}>
                    {skill}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
