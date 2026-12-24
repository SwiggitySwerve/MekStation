import { useMemo } from 'react';

import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { useUnitDesignNames } from '@/components/gameplay/unitDesignNames';
import { GameEventType } from '@/types/gameplay';

const NO_UNITS: readonly IGameUnit[] = [];

/** The units of a campaign battle's opening. Every other battle records its
 * units under their design's name already. */
function campaignUnits(event: IGameEvent | undefined): readonly IGameUnit[] {
  const opening = event?.payload as Partial<IGameCreatedPayload> | undefined;
  return opening?.config?.contractId && Array.isArray(opening.units)
    ? opening.units
    : NO_UNITS;
}

/**
 * The events to show, whose opening names each unit by its design. Campaign
 * battles record the pilot ("MechWarrior 1") or the design's file name
 * ("hunchback-hbk-4g"). The recording itself stays as it is.
 */
export function useReplayDesignNames(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  const at = events.findIndex((e) => e.type === GameEventType.GameCreated);
  const units = campaignUnits(events[at]);
  const nameOf = useUnitDesignNames(units);
  return useMemo(() => {
    const named = units.map((unit) => ({
      ...unit,
      // A unit recorded under its own id is one the recording does not name.
      name: (unit.name !== unit.id && nameOf(unit)) || unit.name,
    }));
    if (named.every(({ name }, index) => name === units[index].name))
      return events;
    return events.map((event, index) =>
      index === at
        ? ({
            ...event,
            payload: { ...event.payload, units: named },
          } as IGameEvent)
        : event,
    );
  }, [events, at, units, nameOf]);
}
