import type { IMapConfiguration } from '@/types/encounter';

import { Select } from '@/components/ui';

import type { StartRides } from './useStartRides';

export interface SlotRides {
  /** The vehicle each unit of the encounter starts in, by slot. */
  readonly aboard?: IMapConfiguration['aboard'];
  /** What the units may start in; absent where that is not to be chosen. */
  readonly rides?: StartRides;
  readonly onAboard?: (
    aboard: NonNullable<IMapConfiguration['aboard']>,
  ) => void;
}

/** The slot of the vehicle a unit starts in, if the battle will allow it. */
export function rideOf(
  slotId: string,
  { aboard, rides }: SlotRides,
): string | undefined {
  const carrier = aboard?.[slotId];
  return carrier !== undefined && rides?.[slotId]?.includes(carrier)
    ? carrier
    : undefined;
}

/** Where a unit starts: a choice only for infantry with a vehicle to ride in. */
export function SlotRide({
  slotId,
  unitName,
  nameOf,
  ...ride
}: SlotRides & {
  readonly slotId: string;
  readonly unitName: string;
  readonly nameOf: (slotId: string) => string;
}): React.ReactElement | null {
  const { aboard, rides, onAboard } = ride;
  const carriers = rides?.[slotId] ?? [];
  if (!onAboard || carriers.length === 0) return null;
  return (
    <label className="text-text-theme-secondary flex w-full items-center justify-between gap-2 text-xs">
      Starts
      <span className="w-64 min-w-0">
        <Select
          aria-label={`${unitName}: Starts`}
          data-testid={`ride-${slotId}`}
          value={rideOf(slotId, ride) ?? ''}
          onChange={({ target: { value } }) => {
            const { [slotId]: _old, ...others } = aboard ?? {};
            onAboard(value ? { ...others, [slotId]: value } : others);
          }}
          options={[
            { value: '', label: 'On the Map' },
            ...carriers.map((carrier) => ({
              value: carrier,
              label: `Aboard ${nameOf(carrier)}`,
            })),
          ]}
        />
      </span>
    </label>
  );
}
