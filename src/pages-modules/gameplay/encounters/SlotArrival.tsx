import type { IMapConfiguration } from '@/types/encounter';

import { LAST_ARRIVAL_TURN } from '@/utils/gameplay/arrivalTurn';

import { WholeNumberField } from './WholeNumberField';

export interface SlotArrivals {
  /** The turn each late unit of the encounter arrives, by its slot. */
  readonly arrivals?: IMapConfiguration['arrivals'];
  /** Absent where the turns are not the player's to set. */
  readonly onArrivals?: (
    arrivals: NonNullable<IMapConfiguration['arrivals']>,
  ) => void;
}

/** The turn a unit arrives: a field, or words where it is not to be changed. */
export function SlotArrival({
  slotId,
  unitName,
  arrivals,
  onArrivals,
}: SlotArrivals & {
  readonly slotId: string;
  readonly unitName: string;
}): React.ReactElement | null {
  const turn = arrivals?.[slotId];
  if (!onArrivals)
    return turn === undefined ? null : (
      <div
        className="text-text-theme-secondary w-full text-xs"
        data-testid={`arrival-${slotId}`}
      >
        Arrives on Turn {turn}
      </div>
    );
  return (
    <label className="text-text-theme-secondary flex w-full items-center justify-between gap-2 text-xs">
      Arrives on Turn
      <span className="w-20">
        <WholeNumberField
          aria-label={`${unitName}: Arrives on Turn`}
          data-testid={`arrival-${slotId}`}
          value={turn ?? 1}
          min={1}
          max={LAST_ARRIVAL_TURN}
          emptyValue={1}
          onValue={(next) => {
            const { [slotId]: _old, ...others } = arrivals ?? {};
            onArrivals(next > 1 ? { ...others, [slotId]: next } : others);
          }}
        />
      </span>
    </label>
  );
}

export function ArrivalNote(): React.ReactElement {
  return (
    <p className="text-text-theme-muted text-xs">
      A unit set to turn 1 starts on the map. If a side would have nobody there,
      its first arrivals start on it.
    </p>
  );
}
