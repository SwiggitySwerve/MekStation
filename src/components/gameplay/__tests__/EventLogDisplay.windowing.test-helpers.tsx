/**
 * Fixtures for the windowed event log tests (perf P3): a long, varied log
 * (initiative, movement, attacks, damage, heat and turn changes, three
 * actors; every event has its own row) and today's unwindowed render of the same events.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { EventRow } from '@/components/gameplay/EventLogDisplayRow';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';

export const ACTORS = {
  atlas: 'ATL-7K',
  hunchback: 'HBK-4G',
  locust: 'LCT-1V',
};
const UNITS = Object.keys(ACTORS);

/** Event `k` of a cycling six-event pattern; ids `ev-<k>`, sequence k + 1. */
function patternEvent(k: number): IGameEvent {
  const turn = Math.floor(k / 6) + 1;
  const unit = UNITS[Math.floor(k / 6) % UNITS.length];
  const target = UNITS[(Math.floor(k / 6) + 1) % UNITS.length];
  const base = {
    id: `ev-${k}`,
    gameId: 'evwin',
    sequence: k + 1,
    timestamp: new Date(Date.UTC(2026, 10, 19, 0, 0, k)).toISOString(),
    turn,
  };
  switch (k % 6) {
    case 0:
      return {
        ...base,
        type: GameEventType.InitiativeRolled,
        phase: GamePhase.Initiative,
        payload: {
          playerRoll: 9,
          opponentRoll: 4,
          winner: GameSide.Player,
          movesFirst: GameSide.Opponent,
        },
      };
    case 1:
      return {
        ...base,
        type: GameEventType.MovementDeclared,
        phase: GamePhase.Movement,
        actorId: unit,
        payload: {
          unitId: unit,
          from: { q: 0, r: 0 },
          to: { q: (k % 5) + 1, r: 0 },
          facing: Facing.Northeast,
          movementType: MovementType.Walk,
          mpUsed: (k % 5) + 1,
          heatGenerated: 0,
        },
      };
    case 2:
      return {
        ...base,
        type: GameEventType.AttackResolved,
        phase: GamePhase.WeaponAttack,
        actorId: unit,
        payload: {
          attackerId: unit,
          targetId: target,
          weaponId: 'ac20',
          roll: (k % 11) + 2,
          toHitNumber: 7,
          hit: true,
          location: 'center_torso',
          damage: 20,
          heat: 7,
          attackerArc: 'front',
          attackId: `atk-${k}`,
        },
      };
    case 3:
    case 4:
      return {
        ...base,
        type: GameEventType.DamageApplied,
        phase: GamePhase.WeaponAttack,
        actorId: unit,
        payload: {
          unitId: target,
          location: k % 6 === 3 ? 'center_torso' : 'left_arm',
          damage: 10,
          armorRemaining: k % 7,
          structureRemaining: 8,
          locationDestroyed: false,
          sourceUnitId: unit,
          attackId: `atk-${k - (k % 6) + 2}`,
        },
      };
    default:
      return {
        ...base,
        type: GameEventType.HeatGenerated,
        phase: GamePhase.Heat,
        actorId: unit,
        payload: {
          unitId: unit,
          amount: 7,
          source: 'firing',
          newTotal: k % 30,
        },
      };
  }
}

export function makeLog(count: number): IGameEvent[] {
  return Array.from({ length: count }, (_, k) => patternEvent(k));
}

/** Rendered rows by event id, as HTML. */
export function rowsHtml(root: ParentNode = document): Map<string, string> {
  const out = new Map<string, string>();
  root
    .querySelectorAll<HTMLElement>('[data-testid="event-row"]')
    .forEach((row) => {
      out.set(row.dataset.eventId ?? '', row.outerHTML);
    });
  return out;
}

/**
 * Today's unwindowed log body (main before perf P3): every row,
 * newest first, rendered as an `EventRow`. Returns each row's HTML in order.
 */
export function fullRenderRows(
  events: readonly IGameEvent[],
  actorLookup?: Record<string, string>,
): Array<[string, string]> {
  const rows = replayLog(events, actorLookup)
    .flatMap((turn) => turn.rows)
    .reverse();
  const { container, unmount } = render(
    <div>
      {rows.map((row) => (
        <EventRow key={row.id} row={row} />
      ))}
    </div>,
  );
  const out = [...rowsHtml(container).entries()];
  unmount();
  return out;
}

/** Scrolls the log's scroll container to `top` and fires its scroll event. */
export function scrollLog(top: number): void {
  const scroller = screen.getByTestId('event-log-content');
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
}

/** Scrolls from top to bottom one `step` at a time, collecting every rendered row. */
export function scrollThroughLog(
  totalHeight: number,
  step: number,
): Map<string, string> {
  const seen = new Map<string, string>();
  for (let top = 0; top <= totalHeight; top += step) {
    scrollLog(top);
    for (const [id, html] of rowsHtml()) {
      const prior = seen.get(id);
      if (prior !== undefined && prior !== html) {
        throw new Error(`row ${id} rendered differently at scrollTop ${top}`);
      }
      seen.set(id, html);
    }
  }
  return seen;
}

export function mountedRowIds(): string[] {
  return screen
    .queryAllByTestId('event-row')
    .map((row) => row.getAttribute('data-event-id') ?? '');
}

export const MAX_HEIGHT = 150; // the play page's feed slot

export function renderLog(
  count: number,
  props: Partial<React.ComponentProps<typeof EventLogDisplay>> = {},
) {
  const events = makeLog(count);
  const utils = render(
    <EventLogDisplay
      events={events}
      actorLookup={ACTORS}
      maxHeight={MAX_HEIGHT}
      {...props}
    />,
  );
  return { events, ...utils };
}

type Props = Partial<React.ComponentProps<typeof EventLogDisplay>>;

export function renderFloating(count: number, props: Props = {}) {
  const events = makeLog(count);
  const utils = render(
    <EventLogDisplay
      events={events}
      actorLookup={ACTORS}
      floating
      collapsed
      {...props}
    />,
  );
  return { ...utils, events };
}

export function makeEvent(
  sequence: number,
  type: GameEventType,
  payload: IGameEvent['payload'],
  turn = 1,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: 'map-1',
    sequence,
    timestamp: `2026-04-29T00:00:0${sequence}.000Z`,
    type,
    turn,
    phase: GamePhase.Movement,
    actorId: 'unit-a',
    payload,
  };
}
