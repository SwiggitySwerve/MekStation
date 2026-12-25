import { useMemo } from 'react';

import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';

import { useNamedUnits } from '@/components/gameplay/unitDesignNames';
import { useHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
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
 * The replay's map at the cursor, from the events of useReplayDesignNames. Each
 * token gets its design apart from its pilot, so that its label is the design.
 */
export function useNamedReplayMap(
  events: readonly IGameEvent[],
  currentSequence: number,
): ReturnType<typeof useHexMapStateFromEvents> {
  const state = useHexMapStateFromEvents(events, currentSequence);
  const units = campaignUnits(
    events.find((e) => e.type === GameEventType.GameCreated),
  );
  return useMemo(() => {
    const designs = new Map(
      units.flatMap(({ id, designName }) =>
        designName ? [[id, designName] as const] : [],
      ),
    );
    if (designs.size === 0) return state;
    return {
      ...state,
      tokens: state.tokens.map((token) => {
        const designName = designs.get(token.unitId);
        return designName ? { ...token, designName } : token;
      }),
    };
  }, [state, units]);
}
