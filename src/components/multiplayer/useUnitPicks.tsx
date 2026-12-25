/**
 * Choosing units in a lobby with hidden information: the controls under a
 * seat the caller may choose for, and the open dialog. The server alone keeps
 * the choices; what is shown here is what it told this player.
 */
import { useEffect, useState } from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IIntentPayload, IOwnPicks } from '@/types/multiplayer/Protocol';
import type { IUnitPick } from '@/types/multiplayer/UnitPick';
import type { IPilot } from '@/types/pilot';
import type { UnitFamily } from '@/types/unit/UnitIndex';

import { isAvailableForAssignment } from '@/components/force/PilotSelector';
import { comparePilotsByGunnery } from '@/components/gameplay/PilotPicker';
import { seatPilot, unitPick } from '@/lib/multiplayer/matchRoster';
import { usePilotSelector } from '@/stores/usePilotStore';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';

import { MechPickerDialog } from './MechPickerDialog';
import { SeatPilotDialog } from './SeatPilotDialog';
import { PilotButton, UnitButton } from './SeatUnitButtons';
import { useMechCatalog } from './useMechCatalog';

/** "Alpha 1", as the player and a screen reader name a seat. */
const nameOf = (seat: IMatchSeat): string => `${seat.side} ${seat.seatNumber}`;

export interface IUnitPicks {
  /** The controls of this seat; nothing when the caller has no say in it. */
  readonly controls: (seat: IMatchSeat) => React.ReactNode;
  readonly dialog: React.ReactNode;
}

export function useUnitPicks({
  seats,
  ownSlot,
  battleSideOf,
  picks,
  onIntent,
}: {
  /** The seats the caller chooses for: their own, or the computer's. */
  readonly seats: readonly IMatchSeat[];
  readonly ownSlot: string | undefined;
  readonly battleSideOf: (seat: IMatchSeat) => GameSide | undefined;
  readonly picks: IOwnPicks | null;
  readonly onIntent: (intent: IIntentPayload) => void;
}): IUnitPicks {
  const [open, setOpen] = useState<{
    readonly slotId: string;
    readonly what: 'unit' | 'pilot';
  } | null>(null);
  const [family, setFamily] = useState<UnitFamily>('battlemechs');
  const pickOf = ({ slotId }: IMatchSeat): IUnitPick | undefined =>
    slotId === ownSlot ? picks?.own : picks?.computers[slotId];
  const units = useMechCatalog(
    open?.what === 'unit' ? family : null,
    seats.flatMap((seat) => pickOf(seat)?.unitRef ?? []),
  );

  const pilots = usePilotSelector((state) => state.pilots);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  const pilotsError = usePilotSelector((state) => state.error);
  const chooses = seats.length > 0;
  useEffect(() => {
    if (chooses) void loadPilots();
  }, [chooses, loadPilots]);

  /** The saved pilot of a seat: the server keeps the name and skills alone. */
  const savedPilotOf = (seat: IMatchSeat): IPilot | undefined => {
    const pick = pickOf(seat);
    return pilots.find(
      ({ name, skills }) =>
        name === pick?.pilotRef &&
        skills.gunnery === pick.gunnery &&
        skills.piloting === pick.piloting,
    );
  };
  const typedPilotOf = (seat: IMatchSeat) => {
    const { pilotRef, gunnery, piloting } = pickOf(seat) ?? {};
    return seatPilot(seat.side, seat.seatNumber, {
      pilotName: pilotRef,
      gunnery,
      piloting,
    });
  };

  const seat = seats.find(({ slotId }) => slotId === open?.slotId);
  const pick = seat && pickOf(seat);
  const close = () => setOpen(null);
  const choose = (unit: IUnitPick) => {
    if (seat) onIntent({ kind: 'PickUnit', slotId: seat.slotId, unit });
    close();
  };

  let dialog: React.ReactNode = null;
  if (seat && open?.what === 'unit')
    dialog = (
      <MechPickerDialog
        title={`${nameOf(seat)} Unit`}
        side={battleSideOf(seat) === GameSide.Opponent ? 'opponent' : 'player'}
        family={family}
        setFamily={setFamily}
        mechs={units}
        onPick={(unitRef) => choose({ ...pick, unitRef })}
        onClose={close}
      />
    );
  if (seat && pick && open?.what === 'pilot')
    dialog = (
      <SeatPilotDialog
        seat={nameOf(seat)}
        row={{ savedPilot: savedPilotOf(seat), typed: typedPilotOf(seat) }}
        savedPilots={pilots
          .filter(isAvailableForAssignment)
          .sort(comparePilotsByGunnery)}
        taken={
          new Set(
            seats.flatMap((each) =>
              each === seat ? [] : (savedPilotOf(each)?.id ?? []),
            ),
          )
        }
        pilotsError={pilotsError !== null}
        onSave={({ savedPilotId, ...typed }) =>
          choose(
            unitPick(
              pick.unitRef,
              seatPilot(seat.side, seat.seatNumber, typed),
              pilots.find(({ id }) => id === savedPilotId),
            ),
          )
        }
        onClose={close}
      />
    );

  return {
    dialog,
    controls: (each) => {
      if (!seats.includes(each)) return null;
      const chosen = pickOf(each);
      const { slotId } = each;
      return (
        <div className="flex w-full items-center gap-2">
          <div className="w-44 shrink-0 sm:w-auto sm:min-w-0 sm:flex-[6]">
            <UnitButton
              label={`${nameOf(each)} Unit`}
              name={chosen ? units.unitName(chosen.unitRef) : 'Choose Unit'}
              primary={!chosen && slotId === ownSlot}
              onClick={() => setOpen({ slotId, what: 'unit' })}
            />
          </div>
          {chosen ? (
            <PilotButton
              seat={nameOf(each)}
              {...typedPilotOf(each)}
              onClick={() => setOpen({ slotId, what: 'pilot' })}
            />
          ) : (
            <p className="text-text-theme-secondary min-w-0 flex-[5] basis-0 text-sm">
              {slotId === ownSlot
                ? 'Only you see what you choose.'
                : 'Without a choice the server draws one.'}
            </p>
          )}
        </div>
      );
    },
  };
}
