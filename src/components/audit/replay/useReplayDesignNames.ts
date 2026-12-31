import { useMemo } from 'react';

import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { useNamedUnits } from '@/components/gameplay/unitDesignNames';
import { useHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { unitDesignation } from '@/lib/battle-session/unitDesignation';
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
  const named = useNamedUnits(units);
  return useMemo(() => {
    if (named === units) return events;
    return events.map((event, index) =>
      index === at
        ? ({
            ...event,
            payload: { ...event.payload, units: named },
          } as IGameEvent)
        : event,
    );
  }, [events, at, units, named]);
}

/**
 * The replay's map at the cursor. It is built from the recording: the opening
 * of useReplayDesignNames holds names for show, which the check of a recorded
 * opening refuses. From there each token takes its name, and its design apart
 * from its pilot, so that its label and initials are the design's.
 */
export function useNamedReplayMap(
  recorded: readonly IGameEvent[],
  named: readonly IGameEvent[],
  currentSequence: number,
): ReturnType<typeof useHexMapStateFromEvents> {
  const state = useHexMapStateFromEvents(recorded, currentSequence);
  const units = campaignUnits(
    named.find((e) => e.type === GameEventType.GameCreated),
  );
  return useMemo(() => {
    const names = new Map(
      units.flatMap(({ id, name, designName, unitType }) =>
        designName
          ? [
              [
                id,
                {
                  name,
                  designName,
                  designation: unitDesignation(designName, unitType),
                },
              ] as const,
            ]
          : [],
      ),
    );
    if (names.size === 0) return state;
    return {
      ...state,
      tokens: state.tokens.map((token) => ({
        ...token,
        ...names.get(token.unitId),
      })),
    };
  }, [state, units]);
}
