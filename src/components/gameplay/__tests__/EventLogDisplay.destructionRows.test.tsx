/**
 * Destruction rows in the event log: a destroyed unit must read as a
 * different result from a component loss, component rows must name the
 * unit and the lost component, and a miss keeps its muted readout.
 *
 * Events come from the real factories. Fog-of-war delivers a hidden
 * wreck as `{ unitId }` only and drops component events for unseen
 * units (`filterUnitDestroyedForViewer`, `filterObserverVisibleEvent`),
 * so rows may only show what the delivered payload holds.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { GameEventType, GamePhase } from '@/types/gameplay';
import {
  createAttackResolvedEvent,
  createComponentDestroyedEvent,
  createCriticalHitResolvedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';

const ACTORS = { atlas: 'ATL-7K', locust: 'LCT-1V' };

const unitDestroyed = createUnitDestroyedEvent({
  gameId: 'g',
  sequence: 1,
  turn: 3,
  phase: GamePhase.WeaponAttack,
  unitId: 'atlas',
  cause: 'ammo_explosion',
});
const componentDestroyed = createComponentDestroyedEvent({
  gameId: 'g',
  sequence: 2,
  turn: 3,
  unitId: 'locust',
  location: 'right_arm',
  componentType: 'weapon',
  slotIndex: 1,
  componentName: 'Medium Laser',
});
const criticalDestroyed = createCriticalHitResolvedEvent({
  gameId: 'g',
  sequence: 3,
  turn: 3,
  phase: GamePhase.WeaponAttack,
  unitId: 'locust',
  location: 'left_torso',
  slotIndex: 0,
  componentType: 'heat_sink',
  componentName: 'Heat Sink',
  effect: 'heat_sink_destroyed',
  destroyed: true,
});
const miss = createAttackResolvedEvent({
  gameId: 'g',
  sequence: 4,
  turn: 3,
  attackerId: 'locust',
  targetId: 'atlas',
  weaponId: 'ml-1',
  roll: 4,
  toHitNumber: 8,
  hit: false,
});
/** What fog delivers for a wreck the viewer cannot see. */
const hiddenWreck: IGameEvent = {
  ...createUnitDestroyedEvent({
    gameId: 'g',
    sequence: 5,
    turn: 3,
    phase: GamePhase.WeaponAttack,
    unitId: 'atlas',
    cause: 'ct_destroyed',
  }),
  payload: { unitId: 'atlas' },
};

function renderLog(events: readonly IGameEvent[]) {
  return render(<EventLogDisplay events={events} actorLookup={ACTORS} />);
}

function rowFor(event: IGameEvent): HTMLElement {
  const row = screen
    .getAllByTestId('event-row')
    .find((el) => el.getAttribute('data-event-id') === event.id);
  if (!row) throw new Error(`no row for ${event.type}`);
  return row;
}

/** What a screen reader reads: text outside aria-hidden subtrees. */
function spokenText(el: Element): string {
  if (el.getAttribute('aria-hidden') === 'true') return '';
  return Array.from(el.childNodes)
    .map((node) =>
      node.nodeType === Node.TEXT_NODE
        ? (node.textContent ?? '')
        : node instanceof Element
          ? spokenText(node)
          : '',
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function iconType(row: HTMLElement): string | null {
  return row.getAttribute('data-event-icon');
}

describe('EventLogDisplay destruction rows', () => {
  it('shows a destroyed unit as a different result from a component loss', () => {
    renderLog([unitDestroyed, componentDestroyed, criticalDestroyed]);
    const unitRow = rowFor(unitDestroyed);
    const componentRows = [
      rowFor(componentDestroyed),
      rowFor(criticalDestroyed),
    ];

    for (const componentRow of componentRows) {
      expect(iconType(unitRow)).not.toBe(iconType(componentRow));
    }
    // Not by colour or glyph alone: the spoken row names the result.
    expect(spokenText(unitRow)).toMatch(/ATL-7K destroyed/);
    for (const componentRow of componentRows) {
      expect(spokenText(componentRow)).not.toMatch(/ATL-7K destroyed/);
    }
  });

  it('names the unit and the lost component on a component row', () => {
    renderLog([componentDestroyed]);
    const row = rowFor(componentDestroyed);

    expect(row).toHaveAttribute('data-unit-id', 'locust');
    expect(row).toHaveTextContent('LCT-1V');
    expect(row).toHaveTextContent('Medium Laser');
    expect(row).toHaveTextContent('Right Arm');
    expect(row).not.toHaveTextContent(/^Component destroyed$/);
  });

  it('finds every component loss by the unit name', () => {
    renderLog([unitDestroyed, componentDestroyed, criticalDestroyed]);
    fireEvent.change(screen.getByLabelText('Search Event Log'), {
      target: { value: 'LCT-1V' },
    });

    // Both component rows belong to LCT-1V; the wreck is ATL-7K's.
    expect(screen.getByRole('status')).toHaveTextContent('Match 1 of 2');
  });

  it('keeps a miss muted and readable beside destruction rows', () => {
    renderLog([unitDestroyed, componentDestroyed, miss]);
    const missRow = rowFor(miss);

    expect(iconType(missRow)).toBe('miss');
    expect(spokenText(missRow)).toMatch(/rolled 4 , needed 8\+ .* Miss$/);
    expect(iconType(missRow)).not.toBe(iconType(rowFor(unitDestroyed)));
    expect(iconType(missRow)).not.toBe(iconType(rowFor(componentDestroyed)));
  });

  it('shows a fogged wreck as destroyed without an invented cause', () => {
    renderLog([hiddenWreck]);
    const row = rowFor(hiddenWreck);

    expect(hiddenWreck.type).toBe(GameEventType.UnitDestroyed);
    expect(row).toHaveTextContent(/ATL-7K destroyed$/);
    expect(spokenText(row)).not.toMatch(
      /center torso|ct destroyed|ammo|damage|component/i,
    );
  });
});
